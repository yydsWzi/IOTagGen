export const EVENT_STATUSES = {
  running: '未结束', completed: '完成', failed: '失败', blocked: '已阻断',
  cancelled: '已取消', warning: '警告', info: '记录',
} as const;

export type EventStatus = keyof typeof EVENT_STATUSES;

export interface EventSummary {
  id: string;
  sessionId: string;
  time: string;
  area: string;
  action: string;
  status: EventStatus;
  message: string;
  version: string;
  runtime: 'desktop' | 'browser';
  durationMs?: number;
}

export interface EventStep {
  time: string;
  label: string;
  details?: unknown;
}

export interface AppEvent {
  format: 'iotaggen-event-v1';
  summary: EventSummary;
  steps: EventStep[];
}

export interface StoredEvent extends EventSummary {
  bytes: number;
  modifiedMs?: number;
}

export type CleanupTarget = Pick<StoredEvent, 'id' | 'time' | 'bytes' | 'modifiedMs' | 'status'>;

export interface EventListing {
  items: StoredEvent[];
  bytes: number;
  unreadable: number;
  directory?: string;
}

export const EVENT_ID_PATTERN = /^\d{17}-[a-f0-9-]{36}$/;

export function parseEventFile(text: string): AppEvent {
  const event = JSON.parse(text.replace(/^\uFEFF/, ''));
  const summary = event?.summary;
  if (event?.format !== 'iotaggen-event-v1' || typeof summary?.id !== 'string' || !EVENT_ID_PATTERN.test(summary.id)
    || !['sessionId', 'time', 'area', 'action', 'message', 'version'].every(key => typeof summary[key] === 'string')
    || !Number.isFinite(Date.parse(summary.time)) || typeof summary.status !== 'string' || !Object.hasOwnProperty.call(EVENT_STATUSES, summary.status)
    || !['desktop', 'browser'].includes(summary.runtime)
    || !Array.isArray(event.steps) || !event.steps.every(step => step && typeof step.label === 'string' && typeof step.time === 'string')) {
    throw new Error('该文件不是受支持的 IOTagGen 事件文件，或文件内容已损坏。');
  }
  return event;
}

export function encodeEventFile(event: AppEvent): string {
  // 将摘要放在首行，浏览历史时无需读取大型诊断明细。
  return `{"summary":${JSON.stringify(event.summary)},\n"format":${JSON.stringify(event.format)},"steps":${JSON.stringify(event.steps, null, 2)}}\n`;
}
