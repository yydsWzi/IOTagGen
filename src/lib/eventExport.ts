import JSZip from 'jszip';
import { readEvent, safeJSON } from './appEvents';
import { encodeEventFile, EVENT_STATUSES, type EventSummary, type StoredEvent } from './eventTypes';

export type EventFilters = { query: string; area: string; status: string; from: string; to: string };
export const emptyFilters: EventFilters = { query: '', area: '', status: '', from: '', to: '' };

export function filterEvents(items: StoredEvent[], filters: EventFilters, checked: ReadonlySet<string>) {
  const { from, to, status, area, query } = filters;
  const start = from ? Date.parse(from) : -Infinity;
  const end = to ? Date.parse(to) : Infinity;
  const error = Number.isNaN(start) || Number.isNaN(end) ? '请填写有效的本地时间。'
    : start > end ? '开始时间不能晚于结束时间。' : '';
  const term = query.trim().toLowerCase();
  const matches = error ? [] : items.filter(item => {
    const time = Date.parse(item.time);
    return time >= start && time < end + 60000 && (!area || item.area === area) && (!status || item.status === status)
      && (!term || [item.area, item.action, item.message, item.sessionId, item.id, item.version, new Date(time).toLocaleString()]
        .some(value => value.toLowerCase().includes(term)));
  });
  return { error, matches, selected: matches.filter(item => checked.has(item.id)) };
}

export function formatBytes(bytes: number) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let index = 0;
  while (bytes >= 1024 && index < units.length - 1) { bytes /= 1024; index++; }
  return `${bytes.toFixed(index ? 2 : 0)} ${units[index]}`;
}

export function cleanupCutoff(period: 'all' | 'month' | 3 | 7, now = new Date()) {
  if (period === 'all') return Infinity;
  const cutoff = new Date(now);
  if (period === 'month') {
    // 3 月 31 日回退到 2 月最后一天，避免 JS 日期自动进位至 3 月。
    cutoff.setDate(1);
    cutoff.setMonth(cutoff.getMonth() - 1);
    const lastDay = new Date(cutoff.getFullYear(), cutoff.getMonth() + 1, 0).getDate();
    cutoff.setDate(Math.min(now.getDate(), lastDay));
  } else cutoff.setDate(cutoff.getDate() - period);
  return cutoff.getTime();
}

export async function buildEventArchive(
  items: StoredEvent[], filters: EventFilters, scope: 'filtered' | 'checked', note: string,
  progress: (message: string) => void, read = readEvent,
) {
  if (!items.length) throw new Error('没有可导出的事件。');
  // JSZip 使用 ZIP32。限制文件数量并预留清单、目录和时间线的位置。
  if (items.length > 65531 || items.reduce((sum, item) => sum + item.bytes, 0) >= 2 ** 32) {
    throw new Error('事件过多，超出 ZIP 容量。请缩小时间段分批导出。');
  }
  const ordered = [...items].sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.id.localeCompare(b.id));
  const zip = new JSZip();
  const entries: { file: string; summary: EventSummary; stepCount: number }[] = [];
  const exportedAt = new Date().toISOString();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timeline = [`IOTagGen 事件反馈 · ${ordered.length} 条 · ${timeZone}`, note.trim(), ''];
  const encoder = new TextEncoder();
  for (const item of ordered) {
    const file = `events/${item.id}.json`;
    try {
      const event = safeJSON(await read(item.id));
      const summary: EventSummary = event.summary;
      // 对照导出时的列表，防止正在处理的事件改变状态后落入错误的筛选范围。
      if (['id', 'time', 'status', 'action', 'area', 'message', 'version', 'sessionId', 'runtime', 'durationMs']
        .some(key => summary[key] !== item[key])) throw new Error('摘要已更新，请刷新后重试。');
      zip.file(file, encoder.encode(encodeEventFile(event)));
      entries.push({ file, summary, stepCount: event.steps.length });
      timeline.push(`${new Date(summary.time).toLocaleString()} [${EVENT_STATUSES[summary.status]}] ${summary.area} · ${summary.action}`,
        `${summary.message}  (${summary.runtime} ${summary.version})`, file, '');
    } catch (error) {
      throw new Error(`无法导出 ${file}，${error instanceof Error ? error.message : String(error)}`);
    }
    if (entries.length === 1 || entries.length % 25 === 0 || entries.length === ordered.length) {
      progress(`读取事件 ${entries.length} / ${ordered.length}`);
    }
  }
  zip.file('manifest.json', JSON.stringify({
    format: 'iotaggen-event-export-v1', exportedAt, timeZone, scope, filters, note: note.trim(),
    count: entries.length, firstEventAt: ordered[0].time, lastEventAt: ordered[ordered.length - 1].time, entries,
  }, null, 2));
  zip.file('timeline.txt', '\uFEFF' + timeline.join('\r\n'));
  let lastPercent = -1;
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 4 }, streamFiles: true },
    ({ percent }) => {
      const value = Math.floor(percent);
      if (value !== lastPercent) progress(`压缩事件 ${value}%`);
      lastPercent = value;
    });
}
