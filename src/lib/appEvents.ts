import packageInfo from '../../package.json';
import { encodeEventFile, parseEventFile, type AppEvent, type CleanupTarget, type EventListing, type EventStatus, type StoredEvent } from './eventTypes';

const areaNames: Record<string, string> = {
  config: '模块配置', 'io-table': 'IO详情表', 'config-from-io': 'IO新增',
  'signal-table': '信号拉线表', 'power-cable': '电力拉线表', 'plc-table': 'STEP7通讯点表',
  'point-check': '点位核对', tools: '工程师小工具', help: '帮助文档', feedback: '意见反馈',
};

const uniqueId = () => globalThis.crypto.randomUUID?.() ??
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, '0')).join('');
const sessionId = uniqueId();
let currentArea = '系统';
let database: Promise<IDBDatabase> | undefined;
let storageError = '';
let recentStorageFailure = '';
const changes = new EventTarget();

export function describeEventError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const cause = (error as Error & { cause?: unknown }).cause;
  return { name: error.name, message: error.message, stack: error.stack,
    ...(cause !== undefined && cause !== error ? { cause } : {}) };
}

export function safeJSON(value: unknown) {
  const parents: object[] = [];
  return JSON.parse(JSON.stringify(value, function (key, item) {
    if (/^(password|passwd|secret|token|authorization|cookie|api[_-]?key|private[_-]?key)$/i.test(key)) return '[已隐藏]';
    if (typeof item === 'bigint') return item.toString();
    if (item instanceof Error) {
      const cause = (item as Error & { cause?: unknown }).cause;
      if (parents.includes(item)) return '[循环引用]';
      return { name: item.name, message: item.message, stack: item.stack,
        ...(cause !== undefined ? { cause: parents.some(parent => (parent as { cause?: unknown }).cause === item) || cause === item ? String(cause) : cause } : {}) };
    }
    if (item instanceof Map) item = Array.from(item.entries());
    if (item instanceof Set) item = Array.from(item.values());
    if (item && typeof item === 'object') {
      while (parents.length && parents[parents.length - 1] !== this) parents.pop();
      if (parents.includes(item)) return '[循环引用]';
      parents.push(item);
    }
    return item;
  }) ?? 'null');
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('当前环境无法访问本地事件存储。'));
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('iotaggen-event-files', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('summaries', { keyPath: 'id' });
        request.result.createObjectStore('files');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(error => { database = undefined; throw error; });
  }
  return database;
}

function readStore<T>(db: IDBDatabase, store: string, get: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = get(db.transaction(store).objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function persist(event: AppEvent) {
  const encoded = encodeEventFile(event);
  if (window.electronAPI?.events) {
    await window.electronAPI.events.save(event.summary.id, encoded);
  } else {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['summaries', 'files'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('本地事件存储事务中止'));
      const blob = new Blob([encoded], { type: 'application/json' });
      tx.objectStore('summaries').put({ ...event.summary, bytes: blob.size, modifiedMs: Date.now() });
      tx.objectStore('files').put(blob, event.summary.id);
    });
  }
  changes.dispatchEvent(new Event('saved'));
}

export function getEventStorageError() { return storageError; }
export function watchEvents(listener: () => void) {
  changes.addEventListener('saved', listener);
  return () => changes.removeEventListener('saved', listener);
}

export async function listEvents(): Promise<EventListing> {
  if (window.electronAPI?.events) return window.electronAPI.events.list();
  const db = await openDatabase();
  const summaries = await readStore<StoredEvent[]>(db, 'summaries', store => store.getAll());
  // 旧版摘要没有字节数，读取 Blob 的大小即可，无需解码明细。
  const legacy = summaries.filter(item => item.bytes === undefined);
  for (let i = 0; i < legacy.length; i += 32) {
    await Promise.all(legacy.slice(i, i + 32).map(async item => {
      item.bytes = (await readStore<Blob>(db, 'files', store => store.get(item.id)))?.size;
    }));
  }
  const items = summaries.filter(item => Number.isFinite(item.bytes)).reverse();
  return { items, bytes: items.reduce((sum, item) => sum + item.bytes, 0), unreadable: summaries.length - items.length };
}

export async function removeEvents(targets: CleanupTarget[]): Promise<string[]> {
  if (window.electronAPI?.events) return window.electronAPI.events.remove(targets);
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['summaries', 'files'], 'readwrite');
    const summaries = tx.objectStore('summaries');
    const files = tx.objectStore('files');
    const removed: string[] = [];
    tx.oncomplete = () => resolve(removed);
    tx.onabort = () => reject(tx.error ?? new Error('事件清理事务中止'));
    for (const target of targets) {
      const request = summaries.get(target.id);
      request.onsuccess = () => {
        const current: StoredEvent = request.result;
        if (!current || current.time !== target.time || current.status !== target.status
          || current.modifiedMs !== target.modifiedMs || (current.bytes ?? target.bytes) !== target.bytes) return;
        summaries.delete(target.id);
        files.delete(target.id);
        removed.push(target.id);
      };
    }
  });
}

export async function readEvent(id: string): Promise<AppEvent> {
  const text = window.electronAPI?.events
    ? await window.electronAPI.events.read(id)
    : await (await readStore<Blob | undefined>(await openDatabase(), 'files', store => store.get(id)))?.text();
  if (!text) throw new Error('找不到该事件文件。');
  const event = parseEventFile(text);
  if (event.summary.id !== id) throw new Error('事件文件与编号不一致。');
  return event;
}

export function beginEvent(action: string, area = currentArea) {
  const started = new Date();
  const time = started.toISOString();
  const event: AppEvent = {
    format: 'iotaggen-event-v1',
    summary: { id: `${time.replace(/\D/g, '')}-${uniqueId()}`, sessionId, time, area, action,
      status: 'running', message: '', version: packageInfo.version, runtime: window.electronAPI?.isElectron ? 'desktop' : 'browser' },
    steps: [],
  };
  let pending = Promise.resolve();
  let finished = false;
  const flush = () => {
    const snapshot = { ...event, summary: { ...event.summary }, steps: [...event.steps] };
    pending = pending.then(() => persist(snapshot)).then(() => { storageError = ''; recentStorageFailure = ''; }).catch(error => {
      storageError = error instanceof Error ? error.message : String(error);
      if (recentStorageFailure !== storageError) {
        recentStorageFailure = storageError;
        changes.dispatchEvent(new Event('saved'));
      }
    });
    return pending;
  };
  const step = (label: string, details?: unknown) => {
    if (finished) return;
    try {
      event.steps.push({ time: new Date().toISOString(), label, details: details === undefined ? undefined : safeJSON(details) });
    } catch (error) {
      event.steps.push({ time: new Date().toISOString(), label, details: { serializationError: String(error) } });
    }
  };
  return {
    id: event.summary.id, step, flush,
    finish(status: Exclude<EventStatus, 'running'>, message: string, details?: unknown) {
      if (finished) return pending;
      step(message, details);
      finished = true;
      Object.assign(event.summary, { status, message: message.slice(0, 800), durationMs: Date.now() - started.getTime() });
      return flush();
    },
  };
}

export function recordEvent(action: string, status: Exclude<EventStatus, 'running'>, message: string, details?: unknown, area?: string) {
  const event = beginEvent(action, area);
  void event.finish(status, message, details);
  return event.id;
}

export function setEventArea(tab: string) {
  const area = areaNames[tab] ?? tab;
  if (currentArea === area) return;
  currentArea = area;
  recordEvent('页面导航', 'info', `进入${area}`);
}

let requestedEvent = '';
let areaBeforeEventViewer = '';
export function setEventViewerActive(active: boolean) {
  if (active && !areaBeforeEventViewer) {
    areaBeforeEventViewer = currentArea;
    currentArea = '事件记录';
  } else if (!active && areaBeforeEventViewer) {
    currentArea = areaBeforeEventViewer;
    areaBeforeEventViewer = '';
  }
}
export const getRequestedEvent = () => requestedEvent;
export function showEvent(id: string) {
  requestedEvent = id;
  window.dispatchEvent(new Event('open-app-events'));
  window.dispatchEvent(new Event('select-app-event'));
}

export function installEventCapture() {
  const boot = () => recordEvent('应用启动', 'info', '界面已启动', { platform: navigator.platform, userAgent: navigator.userAgent }, '系统');
  const error = (e: ErrorEvent) => recordEvent('界面异常', 'failed', e.message || '运行错误',
    { source: e.filename, line: e.lineno, column: e.colno, error: describeEventError(e.error) });
  const rejection = (e: PromiseRejectionEvent) => recordEvent('未处理的异步异常', 'failed',
    e.reason instanceof Error ? e.reason.message : '异步任务异常', describeEventError(e.reason));
  const fileInfo = (file: File) => ({ name: file.name, bytes: file.size, type: file.type, modified: file.lastModified });
  const files = (e: Event) => {
    const input = e.target;
    if (input instanceof HTMLInputElement && input.type === 'file' && input.files?.length && currentArea !== '事件记录') {
      recordEvent('选择输入文件', 'info', [...input.files].map(file => file.name).join('、'), [...input.files].map(fileInfo));
    }
  };
  const drop = (e: DragEvent) => {
    if (e.dataTransfer?.files.length && currentArea !== '事件记录') {
      const files = [...e.dataTransfer.files];
      recordEvent('拖入文件', 'info', files.map(file => file.name).join('、'), files.map(fileInfo));
    }
  };
  const click = (e: MouseEvent) => {
    if (!(e.target instanceof Element) || currentArea === '事件记录') return;
    const link = e.target.closest<HTMLAnchorElement>('a[download]');
    if (link) {
      recordEvent('请求下载', 'info', link.download);
      return;
    }
    const button = e.target.closest('button');
    if (!button || button.disabled || button.closest('[data-event-navigation]') || button.getAttribute('aria-pressed') === 'true') return;
    const label = (button.getAttribute('aria-label') || button.title || button.textContent || '').trim().replace(/\s+/g, ' ');
    if (label) recordEvent('操作请求', 'info', label.slice(0, 160));
  };
  const clipboard = (e: ClipboardEvent) => {
    if (currentArea !== '事件记录') recordEvent(e.type === 'paste' ? '粘贴操作' : '复制操作', 'info', '剪贴板事件', { types: [...(e.clipboardData?.types ?? [])] });
  };
  const originalError = console.error;
  const originalWarn = console.warn;
  const handleConsole = (original: typeof console.error, status: 'failed' | 'warning', args: unknown[]) => {
    original.apply(console, args);
    const message = args.find((arg): arg is string => typeof arg === 'string')?.slice(0, 500) || '运行诊断';
    recordEvent('运行诊断', status, message, args.map(arg => typeof arg === 'string' || arg instanceof Error ? arg : { type: typeof arg }));
  };
  console.error = (...args) => handleConsole(originalError, 'failed', args);
  console.warn = (...args) => handleConsole(originalWarn, 'warning', args);
  boot();
  window.addEventListener('error', error);
  window.addEventListener('unhandledrejection', rejection);
  for (const [name, handler] of [['change', files], ['drop', drop], ['click', click], ['copy', clipboard], ['paste', clipboard]] as const) {
    document.addEventListener(name, handler as EventListener, true);
  }
  return () => {
    console.error = originalError;
    console.warn = originalWarn;
    window.removeEventListener('error', error);
    window.removeEventListener('unhandledrejection', rejection);
    for (const [name, handler] of [['change', files], ['drop', drop], ['click', click], ['copy', clipboard], ['paste', clipboard]] as const) {
      document.removeEventListener(name, handler as EventListener, true);
    }
  };
}
