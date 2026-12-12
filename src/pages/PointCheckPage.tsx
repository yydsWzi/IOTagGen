import { useCallback, useRef, useState } from 'react';
import * as XLSX from 'xlsx-js-style';
import { HotTable } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import type { CellMeta } from 'handsontable/settings';
import 'handsontable/styles/handsontable.min.css';
import { AlertCircle, CheckCircle2, FileCheck2, FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import { IO_DETAIL_COLUMNS, normalizeCabinetName } from '../export/template/WorkbookTemplateContract';
import { hasExcelCellStrikethrough, restoreImportedStrikethrough } from '../export/tools/ExcelCellUtils';
import { findMatchingDeviceType, hasExpansionValveRemark, hasTestButtonRemark, parseValveCountRemark } from '../export/tools/DeviceInfoImporter';
import { resolveDevicePresetRemark } from '../export/tools/DevicePresetRemark';
import { findEquipmentTypeConflicts, formatEquipmentTypeConflict } from '../export/tools/EquipmentTypeConsistency';
import { useConfigStore } from '../store/configStore';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../components/BusyInteractionGuard';
import { resolveSignalDeviceAlias, type DeviceTypeConfig } from '../types';

registerAllModules();

type Status = 'ok' | 'missing' | 'duplicate' | 'extra' | 'cabinet-mismatch' | 'type-mismatch';
type CheckDirection = 'plc-to-io' | 'io-to-plc';
type RecordItem = { equipment: string; equipmentId: string; point: string; ioAddress?: string; structureName?: string; plcTagName?: string; plcSheet?: string; cabinet?: string; sheet: string; row: number; source: string; remark?: string; nonIo?: boolean; direction?: CheckDirection; plcPoint?: string; status?: Status; message?: string };
type Summary = { kind: 'io' | 'plc'; rows: RecordItem[]; sourceRows?: RecordItem[]; missing: number; duplicate: number; extra: number; cabinetMismatch: number; typeMismatch: number; ok: number; complete: boolean };

const SKIP_IO_SHEETS = new Set(['表格说明', 'Config', 'IO点位统计']);
const str = (value: unknown) => value == null ? '' : String(value).trim();
const key = (value: string) => value.trim().toLocaleUpperCase();
// Point names from different source tables commonly mix "-"/"_" and contain accidental spaces.
const pointKey = (value: string) => value
  .normalize('NFKC')
  .replace(/\s+/g, '')
  .replace(/-/g, '_')
  .toLocaleUpperCase();
const cabinetKey = (value: string) => normalizeCabinetName(value.replace(/_io$/i, ''));
const equipmentKey = (value: string) => pointKey(resolveSignalDeviceAlias(pointKey(value)));
const emptyRow = (row: unknown[]) => row.every((value) => str(value) === '');
const ioRowKey = (item: RecordItem) => `${item.sheet}\u0000${item.row}`;
const isPanelPoint = (item: RecordItem) => pointKey(item.equipment) === 'PANEL';
const isCabinetPoint = (item: RecordItem) => ['PANEL', 'POWER'].includes(pointKey(item.equipment));
const isNonIoRemark = (value: string) => /非\s*[-_]?\s*i\s*[-_]?\s*o|non\s*[-_]?\s*i\s*[-_]?\s*o/i.test(value);

function findHeader(grid: unknown[][], names: string[]): { row: number; columns: number[] } | null {
  for (let row = 0; row < Math.min(grid.length, 30); row += 1) {
    const values = (grid[row] ?? []).map(str).map(key);
    const columns = names.map((name) => values.findIndex((value) => value === key(name)));
    if (columns.every((column) => column >= 0)) return { row, columns };
  }
  return null;
}

function parseBaseline(workbook: XLSX.WorkBook, deviceTypes: DeviceTypeConfig[]): RecordItem[] {
  const result: RecordItem[] = [];
  workbook.SheetNames.forEach((sheet) => {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], { header: 1, defval: '' });
    if (!grid.length) return;
    const header = findHeader(grid, ['设备名称', '设备类型', '所属盘柜']);
    if (!header) return;
    const equipmentIdColumn = header.columns[0];
    const equipmentColumn = header.columns[1];
    const cabinetColumn = header.columns[2];
    const headerValues = (grid[header.row] ?? []).map(str).map(key);
    const remarkColumn = headerValues.findIndex((value) => value === key('备注'));
    const snColumn = headerValues.findIndex((value) => value === key('SN'));
    for (let row = header.row + 1; row < grid.length; row += 1) {
      const values = grid[row] ?? [];
      if (emptyRow(values)) continue;
      const equipment = str(values[equipmentColumn]);
      const equipmentId = str(values[equipmentIdColumn]);
      const cabinet = str(values[cabinetColumn]);
      const remark = remarkColumn >= 0 ? str(values[remarkColumn]) : '';
      const sn = snColumn >= 0 ? str(values[snColumn]) : '';
      const isHintRow = /唯一序号|设备\s*TagName|填写说明/.test(sn)
        || (/设备\s*TagName/.test(equipmentId) && /设备类型名称/.test(equipment));
      if (isHintRow) continue;
      if (!equipment && !equipmentId) continue;
      if (!equipment || !equipmentId || !cabinet) {
        const missingFields = [!equipmentId && '设备名称', !equipment && '设备类型', !cabinet && '所属盘柜'].filter(Boolean).join('、');
        throw new Error(`设备点位表 ${sheet} 第 ${row + 1} 行缺少${missingFields}`);
      }
      const nonIo = isNonIoRemark(remark);
      const definition = findMatchingDeviceType(deviceTypes, equipment);
      if (!nonIo && definition) {
        try {
          resolveDevicePresetRemark(definition, [remark], deviceTypes);
        } catch (error) {
          throw new Error(`设备点位表 ${sheet} 第 ${row + 1} 行：${(error as Error).message}`);
        }
      }
      result.push({ point: '', equipment, equipmentId, cabinet, sheet, row: row + 1, source: '设备点位表', remark, nonIo });
    }
  });
  return result;
}

function parseIo(workbook: XLSX.WorkBook): RecordItem[] {
  const result: RecordItem[] = [];
  workbook.SheetNames.forEach((sheet) => {
    if (SKIP_IO_SHEETS.has(sheet)) return;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], { header: 1, defval: '' });
    if (!grid.length) return;
    const header = findHeader(grid, ['TagName-SCADA', 'Equipment', 'Equipment ID']);
    const pointColumn = header?.columns[0] ?? IO_DETAIL_COLUMNS.tagName.index;
    const equipmentColumn = header?.columns[1] ?? IO_DETAIL_COLUMNS.equipment.index;
    const equipmentIdColumn = header?.columns[2] ?? IO_DETAIL_COLUMNS.equipmentId.index;
    const start = header ? header.row + 1 : 0;
    for (let row = start; row < grid.length; row += 1) {
      const values = grid[row] ?? [];
      const point = str(values[pointColumn]);
      const equipment = str(values[equipmentColumn]);
      const equipmentId = str(values[equipmentIdColumn]);
      if (!point && !equipment && !equipmentId) continue;
      if (key(point) === key('TagName-SCADA') && key(equipment) === key('Equipment') && key(equipmentId) === key('Equipment ID')) continue;
      const cancelled = [
        pointColumn,
        IO_DETAIL_COLUMNS.description.index,
        equipmentColumn,
        equipmentIdColumn,
      ].some((column) =>
        hasExcelCellStrikethrough(workbook.Sheets[sheet][XLSX.utils.encode_cell({ r: row, c: column })]),
      );
      if (cancelled) continue;
      result.push({ point, equipment, equipmentId, ioAddress: str(values[IO_DETAIL_COLUMNS.ioAddress.index]), sheet, row: row + 1, source: 'IO表' });
    }
  });
  return result;
}

function parsePlc(workbook: XLSX.WorkBook): RecordItem[] {
  const result: RecordItem[] = [];
  workbook.SheetNames.forEach((sheet) => {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], { header: 1, defval: '' });
    if (!grid.length) return;
    const headerRow = grid.findIndex((row) => row.some((value) => key(str(value)) === key('IO-LIST-Tagname')));
    if (headerRow < 0) return;
    const header = grid[headerRow] ?? [];
    const pointColumn = header.findIndex((value) => key(str(value)) === key('IO-LIST-Tagname'));
    const plcTagColumn = header.findIndex((value) => key(str(value)) === key('PLC-Tagname'));
    if (pointColumn < 0) return;
    const structureName = str(grid.slice(0, headerRow).flat().find((value) => str(value)) ?? sheet);
    const start = headerRow + 1;
    for (let row = start; row < grid.length; row += 1) {
      const values = grid[row] ?? [];
      const point = str(values[pointColumn]);
      if (!point || point === '/' || point === '-') continue;
      const cancelled = [pointColumn, plcTagColumn].filter((column) => column >= 0).some((column) =>
        hasExcelCellStrikethrough(workbook.Sheets[sheet][XLSX.utils.encode_cell({ r: row, c: column })]),
      );
      if (cancelled) continue;
      result.push({ point, equipment: '', equipmentId: '', structureName, plcTagName: plcTagColumn >= 0 ? str(values[plcTagColumn]) : '', sheet, row: row + 1, source: 'STEP7通讯点表' });
    }
  });
  return result;
}

function equipmentMatches(expected: string, actual: string): boolean {
  const expectedKey = equipmentKey(expected);
  const actualKey = equipmentKey(actual);
  if (expectedKey === 'EMO') return actualKey === 'EMO' || actualKey === 'EMO_NC' || actualKey === 'EMO_NO';
  return expectedKey === actualKey;
}

function baselineMatchesIo(expected: RecordItem, actual: RecordItem): boolean {
  if (pointKey(actual.equipmentId) !== pointKey(expected.equipmentId)) return false;
  if (equipmentMatches(expected.equipment, actual.equipment)) return true;

  // IO generation turns LAU's remark-derived test button into a separate TEST device row.
  return pointKey(expected.equipment) === 'LAU'
    && hasTestButtonRemark(expected.remark ?? '')
    && pointKey(actual.equipment) === 'TEST'
    && pointKey(actual.point) === pointKey(`${expected.equipmentId}_TEST`);
}

function hasRecognizedGeneratedPointRemark(item: RecordItem): boolean {
  const equipment = pointKey(item.equipment);
  const remark = item.remark ?? '';
  return (equipment === 'LAU' && hasTestButtonRemark(remark))
    || (equipment === 'VMB' && hasExpansionValveRemark(remark))
    || (['VDB', 'VDP', 'VMB'].includes(equipment) && parseValveCountRemark(remark) !== null);
}

function ioSummary(baseline: RecordItem[], io: RecordItem[]): Summary {
  const rows: RecordItem[] = [];
  let missing = 0; let duplicate = 0; let extra = 0; let cabinetMismatch = 0; let typeMismatch = 0; let ok = 0;
  const baselineGroups = new Map<string, RecordItem[]>();
  const matchedIoRows = new Set<string>();
  const baselineTypeConflicts = findEquipmentTypeConflicts(baseline.map((item) => ({
    equipmentId: item.equipmentId,
    equipmentType: item.equipment,
    sheet: item.sheet,
    row: item.row,
  })));
  const ioTypeConflicts = findEquipmentTypeConflicts(io.map((item) => ({
    equipmentId: item.equipmentId,
    equipmentType: item.equipment,
    sheet: item.sheet,
    row: item.row,
  })));
  const baselineTypeMismatchIds = new Set(baselineTypeConflicts.map((conflict) => conflict.equipmentId));
  const ioTypeMismatchIds = new Set(ioTypeConflicts.map((conflict) => conflict.equipmentId));
  const baselineTypeMessages = new Map(baselineTypeConflicts.map((conflict) => [conflict.equipmentId, formatEquipmentTypeConflict(conflict)]));
  const ioTypeMessages = new Map(ioTypeConflicts.map((conflict) => [conflict.equipmentId, formatEquipmentTypeConflict(conflict)]));

  baseline.filter((item) => baselineTypeMismatchIds.has(pointKey(item.equipmentId))).forEach((item) => {
    typeMismatch += 1;
    rows.push({ ...item, status: 'type-mismatch', message: baselineTypeMessages.get(pointKey(item.equipmentId)) ?? '同一设备归属于多个设备类型' });
  });
  io.filter((item) => ioTypeMismatchIds.has(pointKey(item.equipmentId))).forEach((item) => {
    matchedIoRows.add(ioRowKey(item));
    typeMismatch += 1;
    rows.push({ ...item, status: 'type-mismatch', message: ioTypeMessages.get(pointKey(item.equipmentId)) ?? '同一设备归属于多个设备类型' });
  });

  baseline.filter((item) => !item.nonIo && !baselineTypeMismatchIds.has(pointKey(item.equipmentId))).forEach((item) => {
    const groupKey = `${equipmentKey(item.equipment)}\u0000${pointKey(item.equipmentId)}`;
    const list = baselineGroups.get(groupKey) ?? [];
    list.push(item);
    baselineGroups.set(groupKey, list);
  });

  baselineGroups.forEach((expectedItems) => {
    const expected = expectedItems[0];
    const matches = io.filter((item) => !ioTypeMismatchIds.has(pointKey(item.equipmentId)) && baselineMatchesIo(expected, item));
    matches.forEach((item) => matchedIoRows.add(ioRowKey(item)));
    if (expectedItems.length > 1) {
      expectedItems.forEach((item) => {
        duplicate += 1;
        rows.push({ ...item, status: 'duplicate', message: '设备点位表中设备类型与设备名称重复' });
      });
      return;
    }

    if (matches.length === 0) {
      missing += 1;
      rows.push({ ...expected, status: 'missing', message: `IO表 Q列“${expected.equipment}”中未找到 R列“${expected.equipmentId}”` });
      return;
    }
    if (matches.length === 1) {
      const match = matches[0];
      if (cabinetKey(expected.cabinet ?? '') !== cabinetKey(match.sheet)) {
        cabinetMismatch += 1;
        rows.push({ ...match, cabinet: expected.cabinet, status: 'cabinet-mismatch', message: `所属盘柜应为“${expected.cabinet}”，实际点位位于 Sheet“${match.sheet}”` });
      } else {
        ok += 1;
        rows.push({ ...match, cabinet: expected.cabinet, status: 'ok', message: hasRecognizedGeneratedPointRemark(expected) ? 'R列唯一且所属盘柜正确，已应用设备备注生成规则' : 'R列唯一且所属盘柜正确，无需核对 O列' });
      }
      return;
    }

    const byO = new Map<string, RecordItem[]>();
    matches.forEach((item) => {
      const list = byO.get(pointKey(item.point)) ?? [];
      list.push(item);
      byO.set(pointKey(item.point), list);
    });
    matches.forEach((item) => {
      const sameO = byO.get(pointKey(item.point)) ?? [];
      let hasIssue = false;
      if (!item.point || sameO.length > 1) {
        duplicate += 1;
        hasIssue = true;
        rows.push({ ...item, cabinet: expected.cabinet, status: 'duplicate', message: !item.point ? 'R列重复时 O列为空' : 'R列重复时 O列不唯一' });
      }
      if (cabinetKey(expected.cabinet ?? '') !== cabinetKey(item.sheet)) {
        cabinetMismatch += 1;
        hasIssue = true;
        rows.push({ ...item, cabinet: expected.cabinet, status: 'cabinet-mismatch', message: `所属盘柜应为“${expected.cabinet}”，实际点位位于 Sheet“${item.sheet}”` });
      }
      if (!hasIssue) {
        ok += 1;
        rows.push({ ...item, cabinet: expected.cabinet, status: 'ok', message: 'R列重复，O列唯一且所属盘柜正确' });
      }
    });
  });

  io.filter((item) => !item.equipmentId).forEach((item) => {
    missing += 1;
    rows.push({ ...item, status: 'missing', message: 'IO表 R列 Equipment ID 为空' });
  });

  // Reverse checking runs only after the baseline-to-IO pass has marked every contained source row.
  io.forEach((item) => {
    if (!item.equipmentId || isPanelPoint(item) || matchedIoRows.has(ioRowKey(item))) return;
    extra += 1;
    rows.push({ ...item, status: 'extra', message: '设备点位表中没有该项目' });
  });
  return { kind: 'io', rows, sourceRows: io, missing, duplicate, extra, cabinetMismatch, typeMismatch, ok, complete: missing === 0 && duplicate === 0 && extra === 0 && cabinetMismatch === 0 && typeMismatch === 0 };
}

function plcSummary(io: RecordItem[], plc: RecordItem[], baseline: RecordItem[]): Summary {
  const byO = new Map<string, RecordItem[]>(); const byR = new Map<string, RecordItem[]>(); const byP = new Map<string, RecordItem[]>(); const byNonIo = new Map<string, RecordItem[]>();
  const cabinetPointKeys = new Set<string>();
  io.forEach((item) => {
    if (isCabinetPoint(item)) {
      if (item.point) cabinetPointKeys.add(pointKey(item.point));
      if (item.equipmentId) cabinetPointKeys.add(pointKey(item.equipmentId));
      return;
    }
    if (item.point) { const list = byO.get(pointKey(item.point)) ?? []; list.push(item); byO.set(pointKey(item.point), list); }
    if (item.equipmentId) { const list = byR.get(pointKey(item.equipmentId)) ?? []; list.push(item); byR.set(pointKey(item.equipmentId), list); }
  });
  plc.forEach((item) => { const list = byP.get(pointKey(item.point)) ?? []; list.push(item); byP.set(pointKey(item.point), list); });
  baseline.filter((item) => item.nonIo).forEach((item) => { const list = byNonIo.get(pointKey(item.equipmentId)) ?? []; list.push(item); byNonIo.set(pointKey(item.equipmentId), list); });
  const missing = 0; let duplicate = 0; let extra = 0; let ok = 0;
  const rows: RecordItem[] = plc.map((item) => {
    const normalizedPoint = pointKey(item.point);
    const first = byO.get(normalizedPoint) ?? [];
    const second = byR.get(normalizedPoint) ?? [];
    const nonIo = byNonIo.get(normalizedPoint) ?? [];
    const shared = { ...item, direction: 'plc-to-io' as const, plcPoint: item.point };
    if (cabinetPointKeys.has(normalizedPoint)) {
      return { ...shared, status: 'ok', message: '盘柜自身点位（Panel/Power），不参与 PLC 核对' };
    }
    if ((byP.get(normalizedPoint) ?? []).length > 1) {
      duplicate += 1;
      return { ...shared, status: 'duplicate', message: 'STEP7通讯点表 B列重复' };
    }
    if (first.length === 1) {
      ok += 1;
      return { ...shared, status: 'ok', message: '第一次核对：B列匹配 IO表 O列' };
    }
    if (first.length > 1) {
      duplicate += 1;
      return { ...shared, status: 'duplicate', message: '第一次核对：IO表 O列不唯一' };
    }
    if (second.length > 0) {
      ok += 1;
      return { ...shared, status: 'ok', message: `第二次核对：B列匹配 IO表 R列${second.length > 1 ? `（${second.length} 个设备点位）` : ''}` };
    }
    if (nonIo.length === 1) {
      ok += 1;
      return { ...shared, status: 'ok', message: '设备点位表核对：B列匹配备注为“非IO”的设备名称' };
    }
    if (nonIo.length > 1) {
      duplicate += 1;
      return { ...shared, status: 'duplicate', message: '设备点位表中备注为“非IO”的设备名称不唯一' };
    }
    extra += 1;
    return { ...shared, status: 'extra', message: 'IO表及设备点位表的非IO设备中均未找到该通讯点位' };
  });

  // Reverse checking intentionally tries the device-level R value before the point-level O value.
  io.forEach((item) => {
    if (isCabinetPoint(item)) return;
    const byEquipmentId = item.equipmentId ? byP.get(pointKey(item.equipmentId)) ?? [] : [];
    const byTagName = item.point ? byP.get(pointKey(item.point)) ?? [] : [];
    if (byEquipmentId.length > 0 || byTagName.length > 0) {
      const matched = byEquipmentId[0] ?? byTagName[0];
      ok += 1;
      rows.push({ ...item, structureName: matched.structureName, plcTagName: matched.plcTagName, plcSheet: matched.sheet, direction: 'io-to-plc', plcPoint: matched.point, status: 'ok', message: byEquipmentId.length > 0 ? '反向第一次核对：IO表 R列匹配 PLC B列' : '反向第二次核对：IO表 O列匹配 PLC B列' });
      return;
    }
    extra += 1;
    rows.push({ ...item, direction: 'io-to-plc', plcPoint: '', status: 'extra', message: 'STEP7通讯点表 B列中未找到该IO点位（先核对R列，再核对O列）' });
  });
  return { kind: 'plc', rows, missing, duplicate, extra, cabinetMismatch: 0, typeMismatch: 0, ok, complete: missing === 0 && duplicate === 0 && extra === 0 };
}

async function readWorkbook(file: File): Promise<XLSX.WorkBook> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
  restoreImportedStrikethrough(workbook);
  return workbook;
}

const statusText = (status?: Status) => status === 'ok' ? '核对完成' : status === 'duplicate' ? '重复' : status === 'extra' ? '多余' : status === 'cabinet-mismatch' ? '盘柜不符' : status === 'type-mismatch' ? '设备类型不一致' : '缺失';
const sourceLabel = (item: RecordItem, direction?: CheckDirection) => {
  if (direction === 'plc-to-io') return `${item.sheet}｜${item.plcTagName || 'PLC-Tagname未识别'}`;
  return `${item.sheet}｜${item.ioAddress || 'J地址为空'}`;
};

const ResultDetails = ({ summary }: { summary: Summary | null }) => {
  if (!summary) return <div className="flex h-24 items-center justify-center text-xs text-gray-500">尚未核对</div>;
  const rows = summary.rows.filter((item) => item.status !== 'ok');
  const issueCount = summary.missing + summary.duplicate + summary.extra + summary.cabinetMismatch + summary.typeMismatch;
  const isIo = summary.kind === 'io';
  const tableData = rows.map((item) => isIo
    ? [statusText(item.status), sourceLabel(item), item.row, item.equipment || '', item.cabinet || '', item.equipmentId || '', item.point || '', item.message || '']
    : [statusText(item.status), item.direction === 'io-to-plc' ? 'IO表 → PLC通讯表' : 'PLC通讯表 → IO表', sourceLabel(item, item.direction), item.row, item.equipment || '', item.equipmentId || '', item.point || '', item.plcPoint || '', item.message || '']);
  const headers = isIo
    ? ['状态', '来源（Sheet｜J地址）', '行号', 'Q列 Equipment', '应属盘柜', 'R列 Equipment ID', 'O列 TagName-SCADA', '未通过原因']
    : ['状态', '核对方向', '来源（Sheet｜PLC-Tagname或J地址）', '行号', 'Q列 Equipment', 'R列 Equipment ID', 'O列 TagName-SCADA', 'B列 IO-LIST-Tagname', '未通过原因'];
  const widths = isIo
    ? [90, 320, 70, 130, 220, 350, 380, 430]
    : [90, 170, 330, 70, 130, 350, 380, 380, 500];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded bg-green-950/40 px-2 py-1 text-green-300">通过 {summary.ok}</span>
        <span className="rounded bg-orange-950/40 px-2 py-1 text-orange-300">缺失 {summary.missing}</span>
        <span className="rounded bg-red-950/40 px-2 py-1 text-red-300">重复 {summary.duplicate}</span>
        {summary.kind === 'io' && <span className="rounded bg-violet-950/40 px-2 py-1 text-violet-300">盘柜不符 {summary.cabinetMismatch}</span>}
        {summary.typeMismatch > 0 && <span className="rounded bg-red-950/40 px-2 py-1 text-red-300">设备类型不一致 {summary.typeMismatch}</span>}
        {summary.extra > 0 && <span className="rounded bg-yellow-950/40 px-2 py-1 text-yellow-300">多余 {summary.extra}</span>}
        <span className="ml-auto text-gray-500">下表仅显示未通过项，共 {issueCount} 项</span>
      </div>
      {rows.length ? (
        <div className="overflow-hidden rounded border border-gray-600 bg-white">
          <HotTable
            data={tableData}
            colHeaders={headers}
            colWidths={widths}
            width="100%"
            height={Math.min(480, Math.max(180, rows.length * 24 + 32))}
            rowHeaders
            readOnly
            stretchH="none"
            fixedColumnsStart={2}
            manualColumnResize
            manualRowResize
            filters
            dropdownMenu={['filter_by_condition', 'filter_by_value', 'filter_action_bar']}
            multiColumnSorting
            copyPaste
            contextMenu={['copy']}
            language="zh-CN"
            licenseKey="non-commercial-and-evaluation"
            cells={(row, col) => {
              const status = rows[row]?.status ?? 'missing';
              return {
                readOnly: true,
                className: `${col === 0 ? 'htCenter point-check-status-cell ' : ''}point-check-row-${status}`,
              } satisfies CellMeta;
            }}
            className="point-check-grid [&_td]:!text-black [&_th]:!bg-gray-500 [&_th]:!text-white [&_.htCore]:!text-xs"
          />
        </div>
      ) : (
        <div className="rounded border border-green-800/60 bg-green-950/30 p-3 text-xs text-green-300">全部点位通过核对。</div>
      )}
    </div>
  );
};

export const PointCheckPage = () => {
  const [baseline, setBaseline] = useState<RecordItem[]>([]); const [baselineName, setBaselineName] = useState(''); const [ioFile, setIoFile] = useState<File | null>(null); const [plcFile, setPlcFile] = useState<File | null>(null); const [ioResult, setIoResult] = useState<Summary | null>(null); const [plcResult, setPlcResult] = useState<Summary | null>(null); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [isBusy, setIsBusy] = useState(false);
  const baselineInput = useRef<HTMLInputElement>(null); const ioInput = useRef<HTMLInputElement>(null); const plcInput = useRef<HTMLInputElement>(null);
  const clearResults = useCallback(() => { setIoResult(null); setPlcResult(null); setError(''); setNotice(''); }, []);
  const importBaseline = useCallback(async (file: File) => { if (isBusy) return; setIsBusy(true); await waitForBusyGuardPaint(); try { const rows = parseBaseline(await readWorkbook(file), useConfigStore.getState().deviceTypes); if (!rows.length) throw new Error('设备点位表中未找到“设备名称”“设备类型”和“所属盘柜”有效数据'); setBaseline(rows); setBaselineName(file.name); clearResults(); setNotice(`已导入设备点位表：${rows.length} 台基准设备，其中 ${rows.filter((item) => item.nonIo).length} 台非IO设备`); } catch (caught) { setBaseline([]); setBaselineName(''); setError(caught instanceof Error ? caught.message : '设备点位表导入失败'); } finally { setIsBusy(false); } }, [clearResults, isBusy]);
  const runIo = useCallback(async () => { if (isBusy) return; if (!baseline.length) return setError('请先导入设备点位表（必须）'); if (!ioFile) return setError('请选择 IO表'); setIsBusy(true); await waitForBusyGuardPaint(); try { const rows = parseIo(await readWorkbook(ioFile)); if (!rows.length) throw new Error('IO表中未找到有效点位'); const summary = ioSummary(baseline, rows); setIoResult(summary); setPlcResult(null); setError(''); setNotice(summary.complete ? `IO表核对完成：${summary.ok} 行通过` : `IO表发现 ${summary.missing} 项缺失、${summary.duplicate} 项重复、${summary.extra} 项多余、${summary.cabinetMismatch} 项盘柜不符、${summary.typeMismatch} 项设备类型不一致`); } catch (caught) { setIoResult(null); setError(caught instanceof Error ? caught.message : 'IO表核对失败'); } finally { setIsBusy(false); } }, [baseline, ioFile, isBusy]);
  const runPlc = useCallback(async () => { if (isBusy) return; if (!ioResult?.complete) return setError('STEP7通讯点表核对前，必须先完成 IO表核对且无缺失、无重复、无多余、无盘柜不符'); if (!plcFile) return setError('请选择 STEP7通讯点表'); setIsBusy(true); await waitForBusyGuardPaint(); try { const rows = parsePlc(await readWorkbook(plcFile)); if (!rows.length) throw new Error('STEP7通讯点表中未找到 B 列标题为 IO-LIST-Tagname 的有效点位'); const summary = plcSummary(ioResult.sourceRows ?? [], rows, baseline); setPlcResult(summary); setError(''); setNotice(summary.complete ? `PLC通讯核对完成：${summary.ok} 行通过` : `PLC通讯发现 ${summary.missing} 项缺失、${summary.duplicate} 项重复、${summary.extra} 项多余`); } catch (caught) { setPlcResult(null); setError(caught instanceof Error ? caught.message : 'STEP7通讯点表核对失败'); } finally { setIsBusy(false); } }, [baseline, ioResult, isBusy, plcFile]);
  return <div className="space-y-5 p-6 text-white lg:p-8"><BusyInteractionGuard active={isBusy} /><div className="flex items-start justify-between gap-4"><div><div className="flex items-center gap-3"><FileCheck2 className="text-orange-400" size={24} /><h1 className="text-2xl font-bold">点位核对</h1></div><p className="mt-2 text-sm text-gray-400">以设备点位表为基准，依次核对 IO表和 STEP7通讯点表；第二阶段必须建立在 IO表无缺失、无重复、无多余、无盘柜不符的结果上。</p></div><button type="button" onClick={() => { setBaseline([]); setBaselineName(''); setIoFile(null); setPlcFile(null); clearResults(); }} className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs text-gray-400 hover:bg-gray-700 hover:text-red-300"><Trash2 size={14} />清空</button></div>
    <section className="rounded-lg border border-orange-800/50 bg-orange-950/20 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold text-orange-300">基准：设备点位表（必须）</h2><p className="mt-1 text-xs text-gray-500">读取“设备名称”“设备类型”“所属盘柜”和“备注”；识别测试按钮、扩充口气动阀、阀门数量及非IO规则，模板说明行自动忽略。</p></div><button type="button" onClick={() => baselineInput.current?.click()} className="flex items-center gap-1.5 rounded-md bg-orange-500 px-3 py-2 text-xs font-medium text-white hover:bg-orange-600"><Upload size={14} />导入设备点位表</button><input ref={baselineInput} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importBaseline(file); event.currentTarget.value = ''; }} /></div>{baselineName && <p className="mt-3 text-xs text-green-300">{baselineName}：{baseline.length} 台基准设备（非IO {baseline.filter((item) => item.nonIo).length} 台）</p>}</section>
    <div className="space-y-4">
      <section className="rounded-lg border border-gray-700 bg-gray-800/40 p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-gray-200">核对表格一：IO表</h2>
            <p className="mt-1 text-xs leading-5 text-gray-500">先按设备点位表正向核对全部 IO Sheet 的 Q/R/O 与所属盘柜，再反向列出设备点位表中不存在的 IO 行；Q=Panel 的盘柜自身报警点位不参与反向核对。点位比较不区分“-”与“_”，并忽略空白字符。</p>
          </div>
          <button type="button" onClick={() => ioInput.current?.click()} className="flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-gray-700 px-3 py-2 text-xs text-gray-200 hover:bg-gray-600"><FileSpreadsheet size={14} />选择 IO表</button>
          <input ref={ioInput} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(event) => { setIoFile(event.target.files?.[0] ?? null); setIoResult(null); setPlcResult(null); event.currentTarget.value = ''; }} />
        </div>
        {ioFile && <p className="mt-3 truncate text-xs text-gray-300">{ioFile.name}</p>}
        <button type="button" onClick={() => void runIo()} disabled={!baseline.length || !ioFile} className="mt-3 w-full rounded-md bg-orange-500 px-3 py-2 text-xs font-medium text-white hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-gray-700 disabled:text-gray-500">开始核对 IO表</button>
        <div className="mt-4"><ResultDetails summary={ioResult} /></div>
      </section>
      <section className="rounded-lg border border-gray-700 bg-gray-800/40 p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-gray-200">核对表格二：STEP7通讯点表</h2>
            <p className="mt-1 text-xs leading-5 text-gray-500">前置条件：IO表必须无缺失、无重复、无多余、无盘柜不符；先按 B→IO O→IO R→非IO设备执行正向核对，再按 IO R→B、IO O→B 执行反向核对。结果表可从列标题菜单筛选和排序。</p>
          </div>
          <button type="button" onClick={() => plcInput.current?.click()} disabled={!ioResult?.complete} className="flex shrink-0 items-center justify-center gap-1.5 rounded-md bg-gray-700 px-3 py-2 text-xs text-gray-200 hover:bg-gray-600 disabled:cursor-not-allowed disabled:text-gray-600"><FileSpreadsheet size={14} />选择 PLC表</button>
          <input ref={plcInput} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(event) => { setPlcFile(event.target.files?.[0] ?? null); setPlcResult(null); event.currentTarget.value = ''; }} />
        </div>
        {plcFile && <p className="mt-3 truncate text-xs text-gray-300">{plcFile.name}</p>}
        <button type="button" onClick={() => void runPlc()} disabled={!ioResult?.complete || !plcFile} className="mt-3 w-full rounded-md bg-orange-500 px-3 py-2 text-xs font-medium text-white hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-gray-700 disabled:text-gray-500">开始核对 PLC通讯</button>
        <div className="mt-4"><ResultDetails summary={plcResult} /></div>
      </section>
    </div>
    {(error || notice) && <div className={`flex items-start gap-2 rounded-md border px-3 py-2 text-xs ${error ? 'border-red-800 bg-red-950/30 text-red-300' : 'border-gray-700 bg-gray-800/50 text-gray-300'}`}>{error ? <AlertCircle size={15} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-green-400" />}<span>{error || notice}</span></div>}
  </div>;
};
