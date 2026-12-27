import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Download, FolderOpen, RefreshCw, Search, Trash2, Upload, X } from 'lucide-react';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../components/BusyInteractionGuard';
import { getEventStorageError, getRequestedEvent, listEvents, readEvent, recordEvent, removeEvents, watchEvents } from '../lib/appEvents';
import { downloadFile, isElectron, showSaveDialog, writeFile } from '../lib/electronExport';
import { buildEventArchive, cleanupCutoff, emptyFilters, filterEvents, formatBytes } from '../lib/eventExport';
import { encodeEventFile, EVENT_STATUSES, parseEventFile, type AppEvent, type EventListing, type EventStatus } from '../lib/eventTypes';

const PAGE_SIZE = 40;
const DETAIL_SIZE = 80;
const cleanupOptions = [[3, '清除三天前'], [7, '清除七天前'], ['month', '清除一个月前'], ['all', '清除所有']] as const;
const buttonStyle = 'inline-flex items-center gap-2 rounded border border-gray-600 px-3 py-2 text-sm text-gray-100 hover:bg-gray-700 disabled:opacity-40';
const fieldStyle = 'rounded border border-gray-600 bg-gray-900 px-3 py-2 text-sm text-gray-100';
const statusStyle: Record<EventStatus, string> = {
  running: 'bg-sky-900 text-sky-200', completed: 'bg-emerald-900 text-emerald-200',
  failed: 'bg-red-900 text-red-200', blocked: 'bg-orange-900 text-orange-200',
  cancelled: 'bg-gray-700 text-gray-200', warning: 'bg-amber-900 text-amber-200',
  info: 'bg-slate-700 text-slate-200',
};
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
const dateLabel = (time: string) => new Date(time).toLocaleString();

function Status({ status }: { status: EventStatus }) {
  return <span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs ${statusStyle[status]}`}>{EVENT_STATUSES[status]}</span>;
}

function DetailValue({ value }: { value: unknown }) {
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(0);
  if (typeof value === 'string' && value.length > 8000) {
    const count = Math.ceil(value.length / 8000);
    return <div>
      <div className="flex items-center gap-2 pb-2 text-xs text-gray-400">
        <button className={buttonStyle} disabled={page === 0} onClick={() => setPage(page - 1)}>上一段</button>
        <span>{page + 1} / {count} 段</span>
        <button className={buttonStyle} disabled={page + 1 >= count} onClick={() => setPage(page + 1)}>下一段</button>
      </div>
      <pre className="whitespace-pre-wrap break-all text-xs">{value.slice(page * 8000, (page + 1) * 8000)}</pre>
    </div>;
  }
  if (value === null || typeof value !== 'object') {
    return <span className="whitespace-pre-wrap break-all text-gray-200">{value === '' ? '（空文本）' : String(value)}</span>;
  }
  const isArray = Array.isArray(value);
  const keys = !isArray && expanded ? Object.keys(value) : [];
  const count = isArray ? value.length : keys.length;
  const visibleKeys = isArray
    ? value.slice(page * DETAIL_SIZE, (page + 1) * DETAIL_SIZE).map((_, index) => String(page * DETAIL_SIZE + index))
    : keys.slice(page * DETAIL_SIZE, (page + 1) * DETAIL_SIZE);
  return <details onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="cursor-pointer text-sky-300">{isArray ? `${value.length} 条` : '展开字段'}</summary>
    {expanded && <div className="ml-2 mt-2 border-l border-gray-700 pl-3">
      {count > DETAIL_SIZE && <div className="mb-2 flex items-center gap-2 text-xs text-gray-400">
        <button className={buttonStyle} disabled={page === 0} onClick={() => setPage(page - 1)}>上一页</button>
        <span>{page + 1} / {Math.ceil(count / DETAIL_SIZE)}</span>
        <button className={buttonStyle} disabled={(page + 1) * DETAIL_SIZE >= count} onClick={() => setPage(page + 1)}>下一页</button>
      </div>}
      {visibleKeys.map(key => <div key={key} className="grid gap-1 border-b border-gray-700/50 py-1.5 sm:grid-cols-[minmax(4rem,1fr)_minmax(0,3fr)]">
        <span className="break-all text-gray-400">{isArray ? Number(key) + 1 : key}</span>
        <DetailValue value={(value as Record<string, unknown>)[key]} />
      </div>)}
      {!count && <span className="text-gray-400">无内容</span>}
    </div>}
  </details>;
}

export function EventLogPage({ onClose }: { onClose: () => void }) {
  const [listing, setListing] = useState<EventListing>({ items: [], bytes: 0, unreadable: 0 });
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(emptyFilters);
  const [invalidDate, setInvalidDate] = useState(false);
  const [checked, setChecked] = useState(new Set<string>());
  const [panel, setPanel] = useState<'export' | 'cleanup' | ''>('');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState('');
  const [event, setEvent] = useState<AppEvent | null>(null);
  const [opening, setOpening] = useState(false);
  const [external, setExternal] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const selection = useRef(0);
  const listingRequest = useRef(0);

  const refresh = useCallback(async (spinner = true) => {
    const generation = ++listingRequest.current;
    if (spinner) setLoading(true);
    try {
      const result = await listEvents();
      if (generation === listingRequest.current) {
        setListing(result);
        setListError('');
        const ids = new Set(result.items.map(item => item.id));
        setChecked(previous => new Set([...previous].filter(id => ids.has(id))));
      }
    } catch (caught) {
      if (generation === listingRequest.current) setListError(errorMessage(caught));
    } finally {
      if (generation === listingRequest.current) setLoading(false);
    }
  }, []);

  const load = useCallback(async (id: string, file?: File) => {
    const request = ++selection.current;
    setSelected(id);
    setExternal(file?.name ?? '');
    setOpening(true);
    setError('');
    setEvent(null);
    try {
      const result = file ? parseEventFile(await file.text()) : await readEvent(id);
      if (request === selection.current) setEvent(result);
    } catch (caught) {
      if (request === selection.current) setError(errorMessage(caught));
    } finally {
      if (request === selection.current) setOpening(false);
    }
  }, []);

  const openedFromPage = useRef('');
  useEffect(() => {
    void refresh();
    let timer: ReturnType<typeof setTimeout>;
    const stop = watchEvents(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(false), 300);
    });
    const selectRequested = () => {
      const id = getRequestedEvent();
      if (id) { openedFromPage.current = id; void load(id); }
    };
    if (getRequestedEvent() !== openedFromPage.current) selectRequested();
    window.addEventListener('select-app-event', selectRequested);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !working.current) onClose(); };
    window.addEventListener('keydown', escape);
    return () => {
      stop();
      clearTimeout(timer);
      window.removeEventListener('select-app-event', selectRequested);
      window.removeEventListener('keydown', escape);
    };
  }, [refresh, load, onClose]);

  const areas = useMemo(() => [...new Set(listing.items.map(item => item.area))].sort(), [listing]);
  const { matches, selected: picked, error: rangeError } = useMemo(
    () => filterEvents(listing.items, filters, checked), [listing, filters, checked]);
  const hasDateError = invalidDate || !!rangeError;
  const exportDisabled = loading || !!listError || hasDateError;
  const totalSize = (items: EventListing['items']) => formatBytes(items.reduce((sum, item) => sum + item.bytes, 0));
  const updateFilters = (values: Partial<typeof filters>) => {
    setFilters({ ...filters, ...values });
    setPage(0);
    setNotice('');
  };
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const rows = matches.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const storeError = getEventStorageError();

  async function runTask(action: string, task: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    setNotice(action + '中…');
    try {
      await waitForBusyGuardPaint();
      await task();
    } catch (caught) {
      const message = errorMessage(caught);
      setNotice('');
      setError(`${action}失败 · ${message}`);
      recordEvent(action, 'failed', message, caught, '事件记录');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  function exportEvents(scope: 'checked' | 'filtered') {
    if (exportDisabled) return;
    const items = scope === 'checked' ? picked : matches;
    const filename = `IOTagGen_事件反馈_${new Date().toISOString().replace(/\D/g, '')}_${items.length}条.zip`;
    void runTask('导出事件', async () => {
      const path = isElectron() ? await showSaveDialog({ title: '导出事件反馈包', defaultPath: filename,
        filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }] }) : null;
      if (isElectron() && !path) { setNotice('已取消导出。'); return; }
      const data = await buildEventArchive(items, filters, scope, note, setNotice);
      if (path) {
        if (!await writeFile(path, data)) throw new Error('未能保存反馈包。');
      } else {
        downloadFile(new Blob([data], { type: 'application/zip' }), filename);
      }
      const message = `${path ? '已保存' : '已请求下载'} ${items.length} 条事件（${formatBytes(data.byteLength)}）· ${path || filename}`;
      setNotice(message);
      recordEvent('导出事件', path ? 'completed' : 'info', message, { scope, count: items.length }, '事件记录');
    });
  }

  function cleanEvents([period, label]: typeof cleanupOptions[number]) {
    const cutoff = cleanupCutoff(period);
    const targets = listing.items.filter(item => Date.parse(item.time) < cutoff)
      .map(({ id, time, bytes, modifiedMs, status }) => ({ id, time, bytes, modifiedMs, status }));
    if (!targets.length) { setNotice('没有符合清理时间的本地事件。'); return; }
    const size = formatBytes(targets.reduce((sum, item) => sum + item.bytes, 0));
    const range = period === 'all' ? '所有可识别的本地事件' : `${new Date(cutoff).toLocaleString()} 之前的本地事件`;
    if (!window.confirm(`确定清除${range}？\n共 ${targets.length} 条，预计释放 ${size}。\n清理范围不受筛选或勾选限制，不影响已导出的文件或工程配置。清除后无法恢复，请先导出需要保留的事件。`)) return;
    void runTask('清理事件', async () => {
      try {
        const removed = new Set(await removeEvents(targets));
        if (removed.has(selected)) {
          selection.current++;
          setSelected('');
          setEvent(null);
          setOpening(false);
        }
        const skipped = targets.length - removed.size;
        const message = `已清除 ${removed.size} 条事件。${skipped ? `另有 ${skipped} 条已变化或无法清除，请刷新检查。` : ''}`;
        recordEvent(label, skipped ? 'warning' : 'completed', message, { cutoff: period === 'all' ? null : cutoff }, '事件记录');
        setNotice(message);
      } finally { await refresh(); }
    });
  }

  return <fieldset disabled={busy} className="min-w-0 space-y-4 p-4 text-white sm:p-6">
    <BusyInteractionGuard active={busy} />
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 id="event-viewer-title" className="flex items-center gap-2 text-2xl font-bold"><Activity className="text-orange-400" />事件记录</h1>
        <p className="mt-1 text-sm text-gray-400">查看本机操作、处理过程及异常。选中记录后加载事件详情。</p></div>
      <div className="flex flex-wrap gap-2">
        <button className={`${buttonStyle} border-orange-500 bg-orange-600 hover:bg-orange-500`} aria-expanded={panel === 'export'}
          onClick={() => setPanel(panel === 'export' ? '' : 'export')}><Download size={16} />导出事件{picked.length > 0 && `（${picked.length}）`}</button>
        <button className={buttonStyle} autoFocus onClick={onClose}><X size={16} />返回工作页面</button>
        <button className={buttonStyle} onClick={() => void refresh()}><RefreshCw size={16} />刷新</button>
        <button className={buttonStyle} onClick={() => input.current?.click()}><Upload size={16} />打开事件文件</button>
        {window.electronAPI?.events && <button className={buttonStyle} onClick={() => {
          setError('');
          void window.electronAPI.events.openFolder().catch(caught => setError(errorMessage(caught)));
        }}><FolderOpen size={16} />打开所在目录</button>}
      </div>
      <input ref={input} type="file" accept=".json,application/json" className="hidden" onChange={e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (file) void load('', file);
      }} />
    </header>
    <div className="flex flex-wrap items-center gap-3 text-xs text-gray-400">
      <span className="text-sm text-gray-200">事件文件占用 <strong>{loading ? '统计中…' : formatBytes(listing.bytes)}</strong></span>
      <span className="min-w-40 flex-1 break-all">{listing.directory || (window.electronAPI?.events
        ? '应用用户数据目录 logs/events' : '当前浏览器的本地存储，仅统计事件 JSON 大小。')}</span>
      <button className={buttonStyle} aria-expanded={panel === 'cleanup'}
        onClick={() => setPanel(panel === 'cleanup' ? '' : 'cleanup')}><Trash2 size={15} />清理事件</button>
    </div>
    {panel === 'cleanup' && <section className="flex flex-wrap items-center gap-2 rounded-lg border border-red-900 p-3">
      <p className="w-full text-sm text-red-200">清理针对全部本地历史记录，与筛选和勾选无关。无法识别的文件会保留，清理操作会生成一条新事件。</p>
      {cleanupOptions.map(option => <button key={option[0]} disabled={loading || !!listError || !listing.items.length}
        className={`${buttonStyle} hover:bg-red-900`} onClick={() => cleanEvents(option)}>{option[1]}</button>)}
    </section>}
    {(listError || storeError) && <p role="alert" className="rounded bg-red-950 p-3 text-sm text-red-200">事件存储异常 · {listError || storeError}</p>}
    {listing.unreadable > 0 && <p role="status" className="rounded bg-amber-950 p-3 text-sm text-amber-200">{listing.unreadable} 个事件文件的摘要无法读取。</p>}
    {error && <p role="alert" className="rounded bg-red-950 p-3 text-sm text-red-200">{error}</p>}
    {notice && <p role="status" className="break-all rounded bg-sky-950 p-3 text-sm text-sky-200">{notice}</p>}
    <section aria-label="筛选与导出" className="space-y-3 rounded-xl border border-gray-700 bg-gray-800 p-3">
        <div className="flex flex-wrap items-center gap-2" onInput={e => {
          setInvalidDate(!!e.currentTarget.querySelector('input[type="datetime-local"]:invalid'));
        }}>
          <label className="flex min-w-44 flex-1 items-center gap-2"><Search size={16} className="text-gray-400" />
            <input aria-label="搜索记录" className={`${fieldStyle} min-w-0 flex-1`} placeholder="搜索摘要、会话或编号" value={filters.query} onChange={e => updateFilters({ query: e.target.value })} />
          </label>
          <select aria-label="功能筛选" className={fieldStyle} value={filters.area} onChange={e => updateFilters({ area: e.target.value })}>
            <option value="">全部功能</option>{[...new Set([...areas, filters.area].filter(Boolean))].map(value => <option key={value}>{value}</option>)}
          </select>
          <select aria-label="状态筛选" className={fieldStyle} value={filters.status} onChange={e => updateFilters({ status: e.target.value })}>
            <option value="">全部状态</option>{Object.entries(EVENT_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <label className="text-xs text-gray-300">从 <input aria-label="开始时间" type="datetime-local" className={fieldStyle}
            value={filters.from} onChange={e => updateFilters({ from: e.target.value })} /></label>
          <label className="text-xs text-gray-300">至 <input aria-label="结束时间" type="datetime-local" className={fieldStyle}
            value={filters.to} onChange={e => updateFilters({ to: e.target.value })} /></label>
          <button className={buttonStyle} onClick={() => { updateFilters(emptyFilters); setInvalidDate(false); }}>重置筛选</button>
        </div>
        {hasDateError && <p role="alert" className="text-sm text-red-300">{rangeError || '请补全开始或结束时间，或清空该项。'}</p>}
        {panel === 'export' && <div className="space-y-2 border-t border-gray-700 pt-3">
          <p className="text-sm">导出反馈包 <span className="text-xs text-gray-400">按事件开始时间筛选，使用本地时间，包含结束分钟。时间留空表示不限。</span></p>
          <textarea rows={2} className={`${fieldStyle} w-full`} aria-label="问题说明" placeholder="可选填问题说明、复现步骤、预期结果或优化建议"
            value={note} onChange={e => setNote(e.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <button className={`${buttonStyle} bg-sky-800 hover:bg-sky-700`} disabled={exportDisabled || !picked.length}
              onClick={() => exportEvents('checked')}>导出勾选项（{picked.length} 条 · {totalSize(picked)}）</button>
            <button className={buttonStyle} disabled={exportDisabled || !matches.length}
              onClick={() => exportEvents('filtered')}>导出全部筛选结果（{matches.length} 条 · {totalSize(matches)}）</button>
            <span className="text-xs text-gray-300">显示压缩前大小。包含所有分页，筛选范围外的勾选项不会导出。</span>
          </div>
          <p className="text-xs leading-5 text-amber-200">ZIP 仅保存到本地，含问题说明、筛选条件、时间线和事件明细。可能包含工程数据、文件路径或敏感文本，请检查后再手动发送。</p>
        </div>}
    </section>
    <div className="grid gap-4 xl:grid-cols-[minmax(20rem,2fr)_minmax(24rem,3fr)]">
      <section className="min-w-0 rounded-xl border border-gray-700 bg-gray-800 p-4">
        <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-sky-300">
          <button disabled={!matches.length} onClick={() => setChecked(new Set(matches.map(item => item.id)))}>全选筛选结果</button>
          <button disabled={!checked.size} onClick={() => setChecked(new Set())}>取消全部勾选</button>
          <span className="text-gray-300">已勾选 {picked.length} 条{picked.length < checked.size && `（另有 ${checked.size - picked.length} 条已被筛除）`}</span>
        </div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
          <span>{loading ? '正在读取历史…' : `${matches.length} / ${listing.items.length} 条`}</span>
          <div className="flex items-center gap-2">
            <button className={buttonStyle} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</button>
            {currentPage + 1} / {pages}
            <button className={buttonStyle} disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>下一页</button>
          </div>
        </div>
        <div className="max-h-[65vh] divide-y divide-gray-700 overflow-auto">
          {rows.map(item => <div key={item.id} className="flex items-center">
            <input type="checkbox" className="mx-2 h-4 w-4 shrink-0 accent-orange-500" aria-label={`勾选 ${item.action} ${dateLabel(item.time)}`}
              checked={checked.has(item.id)} onChange={e => {
                const next = new Set(checked);
                if (e.target.checked) next.add(item.id); else next.delete(item.id);
                setChecked(next);
              }} />
            <button onClick={() => void load(item.id)} aria-pressed={selected === item.id}
            className={`min-w-0 flex-1 px-2 py-2.5 text-left hover:bg-gray-700 ${selected === item.id ? 'bg-gray-700' : ''}`}>
            <div className="flex items-center justify-between gap-2"><strong className="truncate text-sm">{item.action}</strong><Status status={item.status} /></div>
            <div className="mt-0.5 truncate text-xs text-gray-400">{dateLabel(item.time)} · {item.area}</div>
            {item.message && <div className="mt-0.5 truncate text-xs text-gray-200" title={item.message}>{item.message}</div>}
          </button></div>)}
          {!rows.length && !loading && <p className="py-5 text-center text-sm text-gray-400">{listing.items.length ? '没有符合筛选条件的事件。' : '暂无记录。'}</p>}
        </div>
      </section>
      <section className="min-w-0 rounded-xl border border-gray-700 bg-gray-800 p-4" aria-label="事件详情">
        {opening ? <p className="text-sm text-gray-400">正在加载事件详情…</p> : !event || (selected && !matches.some(item => item.id === selected)) ? <p className="text-sm text-gray-400">选择一条记录，或手动打开一个事件文件。</p> :
          <div key={event.summary.id}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0"><h2 className="break-words text-lg font-semibold">{event.summary.action}</h2>
                <p className="mt-1 break-words text-sm text-gray-300">{event.summary.message}</p></div>
              <Status status={event.summary.status} />
            </div>
            <p className="mt-2 text-xs text-gray-400">{event.summary.area} · {dateLabel(event.summary.time)} · {event.summary.runtime === 'desktop' ? '桌面版' : '网页版'} {event.summary.version}
              {event.summary.durationMs !== undefined && ` · ${(event.summary.durationMs / 1000).toFixed(2)} 秒`}</p>
            <p className="mt-1 break-all text-xs text-gray-400">来源 · {external || `${event.summary.id}.json`}</p>
            <p className="mt-1 break-all text-xs text-gray-400">会话 · {event.summary.sessionId}</p>
            <button className={`${buttonStyle} mt-3`} onClick={() => downloadFile(new Blob([encodeEventFile(event)], { type: 'application/json' }), `${event.summary.id}.json`)}>
              <Download size={15} />下载事件文件
            </button>
            <h3 className="mb-2 mt-4 text-sm font-semibold">处理时间线</h3>
            <ol className="max-h-[58vh] space-y-2 overflow-auto">
              {event.steps.map((step, index) => <li key={index} className="rounded border border-gray-700 p-3 text-sm">
                <p className="mb-1 text-xs tabular-nums text-gray-400">{step.time.slice(11, 23)} UTC</p>
                <p className="break-words">{step.label}</p>
                {step.details !== undefined && <div className="mt-2 rounded bg-gray-900/70 p-2 text-xs"><DetailValue value={step.details} /></div>}
              </li>)}
              {!event.steps.length && <li className="text-sm text-gray-400">此事件尚无处理明细。</li>}
            </ol>
          </div>}
      </section>
    </div>
  </fieldset>;
}
