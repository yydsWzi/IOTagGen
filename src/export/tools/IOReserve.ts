import type { WorkBook } from 'xlsx-js-style';
import type { PLCConfig } from '../../types';
import { extractIORows } from './IOSheetParser';

export const reserveTypes = ['DI', 'DO', 'AI', 'AO'] as const;
type IOType = typeof reserveTypes[number];
export type ReserveLimits = { warning: number; stop: number };
export type ReserveSettings = {
  defaults: ReserveLimits;
  overrides: Record<string, Partial<Record<IOType, ReserveLimits>>>;
};
export const defaultReserveSettings: ReserveSettings = { defaults: { warning: 20, stop: 15 }, overrides: {} };

export function checkIOReserve(workbook: WorkBook, configs: PLCConfig[], settings: ReserveSettings) {
  const warnings: string[] = [];
  const errors: string[] = [];
  for (const config of configs) {
    for (const cabinet of config.cabinets) {
      if (cabinet.isCPUOnly) continue;
      const sheet = workbook.Sheets[cabinet.name];
      if (!sheet) throw new Error(`点数预留校验失败：缺少盘柜「${cabinet.name}」的工作表。`);
      const { rows, errors: rowErrors } = extractIORows(sheet, cabinet.name);
      if (rowErrors.length) throw new Error(rowErrors.join('\n'));
      for (const type of reserveTypes) {
        const points = rows.filter(row => row.ioType === type);
        if (!points.length) continue;
        const free = points.filter(row => !row.occupied).length;
        const limits = settings.overrides[cabinet.id]?.[type] ?? settings.defaults;
        const percentage = free * 100 / points.length;
        if (percentage > limits.warning) continue;
        const stopped = percentage <= limits.stop;
        const threshold = stopped ? limits.stop : limits.warning;
        const message = `${cabinet.name} · ${type}：剩余 ${free}/${points.length} 点（${percentage.toFixed(2)}%），达到${stopped ? '中止' : '警告'}阈值 ${threshold}%`;
        (stopped ? errors : warnings).push(message);
      }
    }
  }
  return { warnings, errors };
}
