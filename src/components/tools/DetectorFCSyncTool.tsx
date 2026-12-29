import React, { useRef, useState } from 'react';
import { STEP7_BLOCKS, detStep7DbNumber, inStep7Range } from './Step7BlockNumbers';
import * as XLSX from 'xlsx-js-style';
import { AlertCircle, Check, Copy, Download, FileSpreadsheet, FileText, Info, Play, Trash2 } from 'lucide-react';
import type { DeviceTypeConfig, PresetPointConfig } from '../../types';
import { PRESET_DEVICE_TYPES } from '../../types';
import { useConfigStore } from '../../store/configStore';
import { generateDevicePoints } from '../../export/tools/TagNameGenerator';
import { IO_DETAIL_COLUMNS, IO_WORKBOOK_TEMPLATE, isIODetailHeaderRow, validateIOWorkbookTemplate } from '../../export/template/WorkbookTemplateContract';
import { getExcelCellString, hasExcelCellStrikethrough, restoreImportedStrikethrough } from '../../export/tools/ExcelCellUtils';
import { Step7IOListPicker, type Step7IOListSelection, getStep7IOAllowedSheets, getStep7IOPLCOptions } from './Step7IOListContext';
import { createDetectorLog, openDetectorLog, type DetectorLogReference } from '../../lib/electronExport';

export type DetectorKind = 'normal' | 'oxygen' | 'tape';
export interface DetectorCommunicationItem { id: string; tag: string; dbNumber: number; base: number; kind: DetectorKind; cancelled: boolean; }
const DETECTOR_INPUT_BITS = { FLT_IN: '0.0', ALM0_IN: '0.1', ALM1_IN: '0.2', ALM2_IN: '0.3' } as const;
const DETECTOR_TAG_INPUTS = { _SF: 'FLT_IN', _A0: 'ALM0_IN', _A1: 'ALM1_IN', _A2: 'ALM2_IN' } as const;
export interface DetectorIoItem { id: string; piw?: string; ai?: string; digital: Partial<Record<keyof typeof DETECTOR_INPUT_BITS, string>>; description: string; warnings: string[]; }
export interface TapeItem { tag: string; values: Partial<Record<'AI_IN' | 'ALM0_IN' | 'ALM1_IN' | 'ALM2_IN' | 'FLT_IN', string>>; }
export interface IsolationItem { tag: string; values: Partial<Record<'A1_ISO' | 'A2_ISO' | 'A1_I_ISO' | 'A2_I_ISO', string>>; }
interface ParsedNetwork { body: string; id: string; dbNumber: number | null; }
interface ParsedFunction { number: number; start: number; end: number; prefix: string[]; networks: ParsedNetwork[]; tail: string[]; }
export interface DetectorProcessOptions { internalFc: number; lauCount: number; geCount: number; normalPreset: string; oxygenPreset: string; slopeOxygen: boolean; tapeMode2: boolean; tape?: Map<string, TapeItem>; isolation?: Map<string, IsolationItem>; }
export interface DetectorProcessResult { text: string; updated: number; added: number; removed: number; generatedFunctions: number[]; }

const INTERNAL_FCS = [
  { name: 'DET_SUB_10_10', fc: 101, lau: 10, ge: 10 }, { name: 'DET_SUB_8_3', fc: 102, lau: 8, ge: 3 },
  { name: 'DET_SUB_5_3', fc: 103, lau: 5, ge: 3 }, { name: 'DET_SUB_3_3', fc: 104, lau: 3, ge: 3 },
  { name: 'DET_SUB_3_5', fc: 106, lau: 3, ge: 5 }, { name: 'DET_SUB_3_8', fc: 107, lau: 3, ge: 8 },
  { name: 'DET_SUB_3_2', fc: 108, lau: 3, ge: 2 }, { name: 'DET_SUB_5_5', fc: STEP7_BLOCKS.detFiveFive, lau: 5, ge: 5 },
] as const;
export const DET_INTERNAL_FCS = INTERNAL_FCS;
const DEFAULT_ISO = { A1_ISO: 'DB5.DBX   46.0', A2_ISO: 'DB5.DBX   46.1', A1_I_ISO: 'DB5.DBX   46.2', A2_I_ISO: 'DB5.DBX   46.3' };
const DET_ID = /^(DET\d+|DET_O2_\d+|DET_TAPE_\d+)$/i;
const classify = (id: string): DetectorKind | null => /^DET_O2_\d+$/i.test(id) ? 'oxygen' : /^DET_TAPE_\d+$/i.test(id) ? 'tape' : /^DET\d+$/i.test(id) ? 'normal' : null;
const cellAt = (sheet: XLSX.WorkSheet, row: number, col: number) => sheet[XLSX.utils.encode_cell({ r: row, c: col })];

function parseDbBase(value: string): { db: number; base: number } {
  const match = value.trim().match(/^DB\s*(\d+)\s*-\s*(\d+)$/i);
  if (!match || Number(match[1]) < 1 || Number(match[2]) < 0) throw new Error(`PLC-DB点位 格式错误：${value || '空'}，必须为 DB号-结构体起始字节`);
  return { db: Number(match[1]), base: Number(match[2]) };
}

export function readDetectorCommunicationWorkbook(workbook: XLSX.WorkBook): Map<string, DetectorCommunicationItem> {
  const sheets = workbook.SheetNames.filter((name) => /^DET/i.test(name.trim()));
  if (!sheets.length) throw new Error('通讯点表中未找到 DET 工作表');
  const result = new Map<string, DetectorCommunicationItem>();
  for (const sheetName of sheets) {
    const sheet = workbook.Sheets[sheetName];
    if (getExcelCellString(sheet?.B2) !== 'IO-LIST-Tagname' || getExcelCellString(sheet?.E2) !== 'PLC-Tagname') throw new Error(`${sheetName} 表头错误：B2 必须为 IO-LIST-Tagname，E2 必须为 PLC-Tagname`);
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    for (let row = 2; row <= range.e.r; row++) {
      const id = getExcelCellString(cellAt(sheet, row, 4)).toUpperCase();
      if (!id || id === 'SPARE_DET') continue;
      if (!DET_ID.test(id)) throw new Error(`${sheetName}!E${row + 1} 的 PLC-Tagname「${id}」格式错误，应为 DET编号、DET_O2_编号 或 DET_TAPE_编号`);
      const kind = classify(id);
      if (!kind) continue;
      if (result.has(id)) throw new Error(`通讯表 PLC-Tagname 重复：${id}`);
      const tagCell = cellAt(sheet, row, 1);
      const tag = getExcelCellString(tagCell);
      const cancelled = !tag || hasExcelCellStrikethrough(tagCell);
      if (cancelled) {
        result.set(id, { id, tag, dbNumber: 0, base: 0, kind, cancelled: true });
        continue;
      }
      const { db, base } = parseDbBase(getExcelCellString(cellAt(sheet, row, 5)));
      result.set(id, { id, tag, dbNumber: detStep7DbNumber(kind, db), base, kind, cancelled: false });
    }
  }
  if (!result.size) throw new Error('通讯点表中未找到 DET 结构体编号');
  const tags = new Map<string, string>();
  for (const item of result.values()) {
    if (item.cancelled) continue;
    const previous = tags.get(item.tag);
    if (previous) throw new Error(`通讯表 IO-LIST-Tagname 重复：${item.tag}（${previous}、${item.id}）`);
    tags.set(item.tag, item.id);
  }
  for (const kind of ['normal', 'oxygen', 'tape'] as const) {
    const step = kind === 'oxygen' ? 62 : 56;
    const byDb = new Map<number, number[]>();
    for (const item of result.values()) if (!item.cancelled && item.kind === kind) byDb.set(item.dbNumber, [...(byDb.get(item.dbNumber) || []), item.base]);
    for (const [db, bases] of byDb) {
      const sorted = [...new Set(bases)].sort((a, b) => a - b);
      for (let index = 1; index < sorted.length; index++) if ((sorted[index] - sorted[index - 1]) % step !== 0) throw new Error('DB' + db + ' 的 ' + kind + ' 结构体起始字节步长异常：' + sorted[index - 1] + ' -> ' + sorted[index] + '，预期步长 ' + step);
    }
  }
  return result;
}

function parsePiw(value: string): string { const match = value.trim().match(/^PIW\s*(\d+)$/i); if (!match || Number(match[1]) > 8192) throw new Error(`必须为有效 PIW 地址：${value || '空'}`); return `PIW   ${Number(match[1])}`; }
function parseI(value: string): string { const match = value.trim().match(/^I\s*(\d+)\.(\d+)$/i); if (!match || Number(match[1]) > 8192 || Number(match[2]) > 7) throw new Error(`必须为有效 I 位地址：${value || '空'}`); return `DB3.DBX   ${Number(match[1])}.${Number(match[2])}`; }
function parseDbx(value: string): string { const match = value.trim().match(/^DB\s*(\d+)\.DBX\s*(\d+)\.(\d+)$/i); if (!match || Number(match[2]) > 8192 || Number(match[3]) > 7) throw new Error(`必须为有效 DBx.DBX 字节.位地址：${value || '空'}`); return `DB${Number(match[1])}.DBX   ${Number(match[2])}.${Number(match[3])}`; }
function parseTapeAi(value: string): string { const normalized = value.trim(); if (/^PIW\s*\d+$/i.test(normalized)) return parsePiw(normalized); const dbd = normalized.match(/^DB\s*(\d+)\.DBD\s*(\d+)$/i); if (dbd) return `DB${Number(dbd[1])}.DBD  ${Number(dbd[2])}`; const marker = normalized.match(/^MD\s*(\d+)$/i); if (marker) return `MD   ${Number(marker[1])}`; throw new Error(`AI_IN 必须为 PIW、MD 或 DBx.DBD 地址：${value || '空'}`); }
function parseTapeBool(value: string): string { return /^I\s*\d+\.\d+$/i.test(value.trim()) ? parseI(value) : parseDbx(value); }
function pointSuffixes(config: DeviceTypeConfig): string[] {
  return generateDevicePoints('__DET__', { ...config, name: 'DET', isCustom: false, customPoints: undefined }, '__DET__')
    .map((point) => point.tagName.replace('__DET__', ''))
    .filter((suffix) => ['_PV', '_A0', '_A1', '_A2', '_SF'].includes(suffix));
}

export function readDetectorIoWorkbook(workbook: XLSX.WorkBook, communication: Map<string, DetectorCommunicationItem>, configByKind: Record<'normal' | 'oxygen', DeviceTypeConfig>, allowedSheets?: Set<string>): Map<string, DetectorIoItem> {
  const errors = validateIOWorkbookTemplate(workbook); if (errors.length) throw new Error(`IO-List 格式错误：\n${errors.join('\n')}`);
  const expected = new Map<string, { id: string; suffix: string }>();
  for (const item of communication.values()) {
    if (item.cancelled || item.kind === 'tape') continue;
    const suffixes = pointSuffixes(configByKind[item.kind]);
    for (const suffix of suffixes) expected.set(`${item.tag}${suffix}`, { id: item.id, suffix });
  }
  const result = new Map<string, DetectorIoItem>(); const seen = new Set<string>(); const cancelled = new Set<string>();
  for (const sheetName of workbook.SheetNames) {
    if (IO_WORKBOOK_TEMPLATE.fixedSheets.includes(sheetName as typeof IO_WORKBOOK_TEMPLATE.fixedSheets[number])) continue;
    if (allowedSheets && !allowedSheets.has(sheetName)) continue;
    const sheet = workbook.Sheets[sheetName]; if (!sheet?.['!ref']) continue; const range = XLSX.utils.decode_range(sheet['!ref']);
    for (let row = range.s.r; row <= range.e.r; row++) {
      if (isIODetailHeaderRow(sheet, row)) continue;
      const tagName = getExcelCellString(cellAt(sheet, row, IO_DETAIL_COLUMNS.tagName.index)); const expectedPoint = expected.get(tagName); if (!expectedPoint) continue;
      const rowCells = Array.from({ length: IO_DETAIL_COLUMNS.equipmentId.index - IO_DETAIL_COLUMNS.tagName.index + 1 }, (_, offset) => cellAt(sheet, row, IO_DETAIL_COLUMNS.tagName.index + offset));
      if (rowCells.some(hasExcelCellStrikethrough)) { cancelled.add(tagName); continue; }
      if (seen.has(tagName)) throw new Error(`IO-List TagName 重复：${tagName}`); seen.add(tagName);
      const item = result.get(expectedPoint.id) || { id: expectedPoint.id, digital: {}, description: '', warnings: [] }; const address = getExcelCellString(cellAt(sheet, row, IO_DETAIL_COLUMNS.ioAddress.index));
      try {
        if (expectedPoint.suffix === '_PV') { if (communication.get(expectedPoint.id)?.kind !== 'tape') item.piw = parsePiw(address); item.description = getExcelCellString(cellAt(sheet, row, IO_DETAIL_COLUMNS.description.index)).trim().replace(/_当前值\s*$/, '').trim(); if (!item.description) throw new Error('PV Description 为空或去除 _当前值后为空'); }
        else item.digital[DETECTOR_TAG_INPUTS[expectedPoint.suffix as keyof typeof DETECTOR_TAG_INPUTS]] = parseI(address);
      } catch (caught) { throw new Error(`${sheetName} 第 ${row + 1} 行 ${tagName}：${caught instanceof Error ? caught.message : '地址错误'}`); }
      result.set(expectedPoint.id, item);
    }
  }
  const missing: string[] = [];
  for (const item of communication.values()) {
    if (item.cancelled || item.kind === 'tape') continue;
    let io = result.get(item.id); if (!io) missing.push(`${item.id}（${item.tag}）全部点位缺失`);
    const suffixes = pointSuffixes(configByKind[item.kind]);
    for (const suffix of suffixes) {
      const tag = `${item.tag}${suffix}`;
      if (cancelled.has(tag)) throw new Error(`通讯表有效但 IO-List 点位带删除线：${tag}`);
      if (suffix === '_PV' && (!io?.description || !io.piw)) missing.push(`${item.id} 缺少 ${tag}`);
      if (suffix !== '_PV' && !seen.has(tag)) {
        const warning = `${item.id} 未找到 ${tag}，对应输入使用默认地址 DB5.DBX   0.0`;
        if (!io) { io = { id: item.id, digital: {}, description: '', warnings: [] }; result.set(item.id, io); }
        io.warnings.push(warning);
      }
    }
    if (!io?.description) missing.push(`${item.id} 缺少有效 _PV Description`);
  }
  if (missing.length) throw new Error(`IO-List 点位不完整，已中止生成：\n${missing.slice(0, 30).join('\n')}`);
  return result;
}

function findHeader(sheet: XLSX.WorkSheet, headers: string[]): number { const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1'); for (let row = range.s.r; row <= Math.min(range.e.r, 10); row++) if (headers.every((header, col) => getExcelCellString(cellAt(sheet, row, col)) === header)) return row; return -1; }
function getTemplateDataSheet(workbook: XLSX.WorkBook, templateName: string): XLSX.WorkSheet {
  const dataSheetNames = workbook.SheetNames.filter((name) => name.trim() !== '说明');
  if (dataSheetNames.length !== 1) throw new Error(`${templateName}必须包含且只能包含一个数据工作表，可另外包含“说明”工作表`);
  return workbook.Sheets[dataSheetNames[0]];
}
function isTemplateInstructionRow(sheet: XLSX.WorkSheet, row: number): boolean {
  return getExcelCellString(cellAt(sheet, row, 0)).startsWith('【说明行，导入时忽略】');
}
export function readTapeWorkbook(workbook: XLSX.WorkBook, communication: Map<string, DetectorCommunicationItem>): Map<string, TapeItem> {
  const sheet = getTemplateDataSheet(workbook, 'TAPE 通讯点位对照表'); const header = findHeader(sheet, ['侦测器名称', 'AI_IN', 'ALM0_IN', 'ALM1_IN', 'ALM2_IN', 'FLT_IN']); if (header < 0) throw new Error('TAPE 对照表表头必须为 A:F：侦测器名称、AI_IN、ALM0_IN、ALM1_IN、ALM2_IN、FLT_IN');
  const result = new Map<string, TapeItem>(); const tags = new Set([...communication.values()].filter((item) => !item.cancelled && item.kind === 'tape').map((item) => item.tag)); const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  for (let row = header + 1; row <= range.e.r; row++) { if (isTemplateInstructionRow(sheet, row)) continue; const tag = getExcelCellString(cellAt(sheet, row, 0)); if (!tag) continue; if (!tags.has(tag)) throw new Error(`TAPE 对照表 A 列无法匹配通讯表 B 列：${tag}`); if (result.has(tag)) throw new Error(`TAPE 对照表 A 列重复：${tag}`); const values: TapeItem['values'] = {}; const cols: Array<keyof TapeItem['values']> = ['AI_IN', 'ALM0_IN', 'ALM1_IN', 'ALM2_IN', 'FLT_IN']; for (let col = 0; col < cols.length; col++) { const value = getExcelCellString(cellAt(sheet, row, col + 1)); if (!value) continue; values[cols[col]] = cols[col] === 'AI_IN' ? parseTapeAi(value) : parseTapeBool(value); } result.set(tag, { tag, values }); }
  for (const tag of tags) if (!result.has(tag)) throw new Error(`TAPE 对照表缺少设备：${tag}`); return result;
}
export function readIsolationWorkbook(workbook: XLSX.WorkBook, communication: Map<string, DetectorCommunicationItem>): Map<string, IsolationItem> {
  const sheet = getTemplateDataSheet(workbook, '区域隔离对照表'); const header = findHeader(sheet, ['侦测器名称', 'A1_ISO', 'A2_ISO', 'A1_I_ISO', 'A2_I_ISO']); if (header < 0) throw new Error('区域隔离对照表表头必须为 A:E：侦测器名称、A1_ISO、A2_ISO、A1_I_ISO、A2_I_ISO'); const tags = new Set([...communication.values()].filter((item) => !item.cancelled).map((item) => item.tag)); const result = new Map<string, IsolationItem>(); const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  for (let row = header + 1; row <= range.e.r; row++) { if (isTemplateInstructionRow(sheet, row)) continue; const tag = getExcelCellString(cellAt(sheet, row, 0)); if (!tag) continue; if (!tags.has(tag)) throw new Error(`区域隔离对照表无法匹配通讯表 B 列：${tag}`); if (result.has(tag)) throw new Error(`区域隔离对照表 A 列重复：${tag}`); const values: IsolationItem['values'] = {}; const cols: Array<keyof IsolationItem['values']> = ['A1_ISO', 'A2_ISO', 'A1_I_ISO', 'A2_I_ISO']; for (let col = 0; col < cols.length; col++) { const value = getExcelCellString(cellAt(sheet, row, col + 1)); if (value) values[cols[col]] = parseDbx(value); } result.set(tag, { tag, values }); } return result;
}

function parseFunctions(lines: string[]): ParsedFunction[] { const result: ParsedFunction[] = []; for (let i = 0; i < lines.length; i++) { const match = lines[i].match(/^\s*FUNCTION\s+FC\s+(\d+)\s*:/i); if (!match) continue; let end = i + 1; while (end < lines.length && !/^\s*END_FUNCTION\s*$/i.test(lines[end])) end++; if (end >= lines.length) throw new Error(`FC${match[1]} 缺少 END_FUNCTION`); const networkStarts: number[] = []; for (let row = i + 1; row < end; row++) if (/^\s*NETWORK\s*$/i.test(lines[row])) networkStarts.push(row); const networks: ParsedNetwork[] = []; for (let n = 0; n < networkStarts.length; n++) { const start = networkStarts[n]; const stop = networkStarts[n + 1] ?? end; const body = lines.slice(start, stop).join('\n'); const reference = body.match(/DET\s*:=\s*DB(\d+)\.([A-Za-z0-9_]+)/i); if (!reference && /\bDET\s*:=/i.test(body)) throw new Error(`FC${match[1]} 第 ${n + 1} 个网络的 DET 参数必须引用 DB号.结构体名`); const id = reference?.[2]?.toUpperCase() || ''; networks.push({ body, id, dbNumber: reference ? Number(reference[1]) : null }); } const first = networkStarts[0] ?? end; result.push({ number: Number(match[1]), start: i, end, prefix: lines.slice(i, first), networks, tail: lines.slice(end, end + 1) }); i = end; } if (!result.length) throw new Error('STL 源码中未找到 FUNCTION FC ... END_FUNCTION'); return result; }
function renderFunction(fn: ParsedFunction, newline: string): string[] { const lines = [...fn.prefix]; fn.networks.forEach((network) => lines.push(...network.body.split('\n'))); lines.push(...fn.tail); return lines.map((line) => line.replace(/^(\s*FUNCTION\s+FC\s+)\d+(\s*:)/i, `$1${fn.number}$2`)); }
function replaceParam(block: string, name: string, value: string): string { const regex = new RegExp(`(^\\s*${name}\\s*:=\\s*)([^,\\r\\n;)]+)([,)])`, 'im'); if (!regex.test(block)) throw new Error(`网络缺少参数 ${name}`); return block.replace(regex, `$1${value}$3`); }
function writeDetectorInputs(block: string, id: string, values: DetectorIoItem['digital']): string {
  const lines = block.split('\n');
  const code = lines.map(line => line.split('//', 1)[0].trim());
  const call = code.findIndex(line => /^CALL\s+FC\s+\d+\s*\(/i.test(line));
  if (call < 0) throw new Error(`${id} 网络缺少 CALL FC`);
  const end = code.findIndex((line, index) => index > call && /\)\s*;$/.test(line));
  if (end < 0) throw new Error(`${id} 的 CALL FC 缺少结束符`);

  // 只替换直接驱动该 L 位的输入。跨越其他指令会把后续报警地址写到第一个输入段。
  const source = /^([ \t]*AN?[ \t]+)DB\d+\.DBX[ \t]*\d+\.[0-7]([ \t]*;[ \t]*(?:\/\/.*)?)$/i;
  for (const [name, bit] of Object.entries(DETECTOR_INPUT_BITS)) {
    const params = code.slice(call + 1, end + 1).filter(line => line.toUpperCase().split(/\s*:=/)[0] === name);
    const local = params[0]?.match(/:=\s*L\s*(\d+\.\d+)\s*(?:,|\)\s*;)$/i);
    if (params.length !== 1 || local?.[1] !== bit) {
      throw new Error(`${id} 的 ${name} 必须唯一且连接 L${bit}，请核对 CALL FC 参数`);
    }
    const writes = code.flatMap((line, index) =>
      line.match(/^=\s*L\s*(\d+\.\d+)\s*;$/i)?.[1] === bit ? [index] : []);
    if (writes.length !== 1 || writes[0] >= call) {
      throw new Error(`${id} 的 ${name} 必须在 CALL FC 前唯一写入 L${bit}`);
    }
    let row = writes[0] - 1;
    while (row >= 0 && !code[row]) row--;
    const input = lines[row]?.match(source);
    if (!input) throw new Error(`${id} 的 ${name} 缺少直接写入 L${bit} 的 A/AN DBX 输入段`);
    const address = values[name as keyof typeof DETECTOR_INPUT_BITS] ?? 'DB5.DBX   0.0';
    lines[row] = input[1] + address + input[2];
  }
  return lines.join('\n');
}
function replaceInterfaceLines(block: string, name: 'LAU' | 'GE', count: number): string { const lines = block.split('\n'); const indexes = lines.map((line, index) => new RegExp(`^\\s*${name}\\d+\\s*:=`, 'i').test(line) ? index : -1).filter((index) => index >= 0); if (!indexes.length) throw new Error(`网络缺少 ${name} 接口`); const first = indexes[0]; const indent = lines[first].match(/^\s*/)?.[0] || '           '; lines.splice(indexes[0], indexes.length); const insertAt = lines.findIndex((line) => new RegExp(`^\\s*A1_ISO\\s*:=`, 'i').test(line)); if (insertAt < 0) throw new Error('网络缺少区域隔离参数'); const spareDb = name === 'LAU' ? STEP7_BLOCKS.lau.db : STEP7_BLOCKS.geSpareDb; const values = Array.from({ length: count }, (_, index) => `${indent}${name}${index + 1}                      := DB${spareDb}.SPARE,`); lines.splice(insertAt, 0, ...values); return lines.join('\n'); }

function updateDetectorNetwork(block: string, item: DetectorCommunicationItem, io: DetectorIoItem | undefined, options: DetectorProcessOptions): string {
  const kind = item.kind; const preset = kind === 'oxygen' ? options.oxygenPreset : options.normalPreset; const modeMap: Record<string, number> = { '单模拟量': 0, '二段干接': 5, '一二段干接': 6, '一二故障干接': 3 }; let sigMode = modeMap[preset]; if (sigMode === undefined) throw new Error(`不支持的 DET 预设：${preset}`);
  const tape = kind === 'tape' ? options.tape?.get(item.tag) : undefined; if (kind === 'tape') { if (!tape) throw new Error(`${item.id} 缺少 TAPE 对照表数据`); sigMode = options.tapeMode2 ? 2 : 1; }
  let updated = block; if (!/^TITLE\s*=.*$/im.test(updated)) throw new Error(`${item.id} 网络缺少 TITLE`); const titleDescription = kind === 'tape' ? item.tag : io?.description; if (!titleDescription) throw new Error(`${item.id} 缺少 TITLE 注释来源`); updated = updated.replace(/^TITLE\s*=.*$/im, `TITLE =${item.id} //${titleDescription}`);
  let inputs: DetectorIoItem['digital'] = {};
  if (tape) {
    if (options.tapeMode2) inputs = tape.values;
    else if (tape.values.AI_IN) updated = replaceParam(updated, 'AI_IN', tape.values.AI_IN);
  } else if (io) {
    // 普通和氧气侦测器只读取所选预设的数字量，未启用的接口恢复默认值。
    if (sigMode === 3) inputs = io.digital;
    if (sigMode === 6) inputs = { ALM1_IN: io.digital.ALM1_IN, ALM2_IN: io.digital.ALM2_IN };
    if (sigMode === 5) inputs = { ALM2_IN: io.digital.ALM2_IN };
  }
  updated = writeDetectorInputs(updated, item.id, inputs);
  const iso = options.isolation?.get(item.tag)?.values || {}; for (const name of ['A1_ISO', 'A2_ISO', 'A1_I_ISO', 'A2_I_ISO'] as const) updated = replaceParam(updated, name, iso[name] || DEFAULT_ISO[name]);
  const fc = kind === 'oxygen' && options.slopeOxygen ? 109 : options.internalFc; updated = updated.replace(/(CALL\s+FC\s+)\d+(\s*\()/i, `$1${fc}$2`); updated = replaceParam(updated, 'ALM_MODE', kind === 'oxygen' ? '1' : '0'); updated = replaceParam(updated, 'SIG_MODE', String(sigMode)); if (sigMode === 1) { updated = replaceParam(updated, 'PIW_IN', '0'); } else if (kind !== 'tape') { updated = replaceParam(updated, 'PIW_IN', io?.piw || '0'); } else { updated = replaceParam(updated, 'PIW_IN', '0'); } if (kind !== 'tape' || sigMode !== 1) updated = replaceParam(updated, 'AI_IN', '0.000000e+00'); updated = replaceParam(updated, 'DET', `DB${item.dbNumber}.${item.id}`); updated = replaceParam(updated, 'SPN_LO', `DB${item.dbNumber}.DBD  ${item.base + 28}`); updated = replaceParam(updated, 'SPN_HI', `DB${item.dbNumber}.DBD  ${item.base + 32}`); updated = replaceInterfaceLines(updated, 'LAU', kind === 'oxygen' && options.slopeOxygen ? 5 : options.lauCount); updated = replaceInterfaceLines(updated, 'GE', kind === 'oxygen' && options.slopeOxygen ? 3 : options.geCount); return updated;
}

export function analyzeDetectorSource(source: string): { kinds: Set<DetectorKind>; functions: number[] } {
  const functions = parseFunctions(source.split(/\r?\n/));
  const kinds = new Set<DetectorKind>();
  for (const fn of functions) for (const network of fn.networks) {
    if (!network.id) continue;
    const kind = classify(network.id);
    if (!kind) throw new Error(`网络中的 DET 结构体编号无法识别：${network.id}`);
    if (network.dbNumber === null) throw new Error(`FC${fn.number} 的 ${network.id} 网络缺少 DET 结构体 DB 引用`);
    const mappedDb = detStep7DbNumber(kind, network.dbNumber);
    if (mappedDb !== fn.number && !(kind === 'oxygen' && network.dbNumber === 89 && fn.number === 89)) {
      throw new Error(`FC${fn.number} 中的 ${network.id} 引用 DB${network.dbNumber}，DET 处理规则要求外层 FC 与结构体 DB 同号。`);
    }
    if (kind !== 'tape' && !inStep7Range(mappedDb, STEP7_BLOCKS.det[kind])) {
      const [first, last] = STEP7_BLOCKS.det[kind];
      throw new Error(`${network.id} 位于 FC${fn.number}/DB${network.dbNumber}，设备类型允许的 DB/FC 号段为 ${first}–${last}。`);
    }
    kinds.add(kind);
  }
  if (!kinds.size) throw new Error('STL 源码中未找到 DET、DET_O2 或 DET_TAPE 网络');
  if (kinds.has('tape') && (kinds.has('normal') || kinds.has('oxygen'))) throw new Error('DET_TAPE 必须与普通 DET/DET_O2 分开生成');
  return { kinds, functions: functions.map((fn) => fn.number) };
}

export function processDetectorSource(source: string, communication: Map<string, DetectorCommunicationItem>, io: Map<string, DetectorIoItem>, options: DetectorProcessOptions): DetectorProcessResult {
  if (!INTERNAL_FCS.some((item) => item.fc === options.internalFc)) throw new Error(`不支持的 DET 内部 FC${options.internalFc}`);
  const newline = source.includes('\r\n') ? '\r\n' : '\n'; const lines = source.split(/\r?\n/); const functions = parseFunctions(lines); const sourceKinds = analyzeDetectorSource(source).kinds; const active = [...communication.values()].filter((item) => !item.cancelled && sourceKinds.has(item.kind)); const activeById = new Map(active.map((item) => [item.id, item])); const template = functions.flatMap((fn) => fn.networks).find((network) => network.id && sourceKinds.has(classify(network.id)!)); if (!template) throw new Error('STL 源码中没有可用于扩展的 DET 模板网络');
  const sourceFunctionsByNumber = new Map(functions.map((fn) => [fn.number, fn]));
  if (sourceFunctionsByNumber.size !== functions.length) throw new Error('STL 源码包含重复的外层 FC 编号');
  for (const item of active) {
    const { dbNumber, kind, id } = item;
    if (kind === 'tape') {
      if (inStep7Range(dbNumber, [STEP7_BLOCKS.det.oxygen[0], STEP7_BLOCKS.det.normal[1]])) {
        throw new Error(`${id} 的 DB/FC${dbNumber} 属于新版普通或氧气 DET 号段，请在通讯表 F 列填写已确认的 TAPE 编号`);
      }
    } else if (!inStep7Range(dbNumber, STEP7_BLOCKS.det[kind])) {
      const [first, last] = STEP7_BLOCKS.det[kind];
      throw new Error(`${id} 的通讯表 F 列为 DB${dbNumber}，对应 DB/FC 应使用 ${first}–${last}`);
    }
    const existing = sourceFunctionsByNumber.get(dbNumber);
    if (existing && !existing.networks.some((network) => classify(network.id) === kind)) {
      throw new Error(`${id} 的目标 FC${dbNumber} 已被其他块占用`);
    }
  }
  const existingIds = new Set<string>();
  const pending = new Map<number, ParsedNetwork[]>();
  const generatedFunctions: number[] = [];
  let updated = 0;
  let removed = 0;
  const buildNetwork = (network: ParsedNetwork, item: DetectorCommunicationItem): ParsedNetwork => ({
    id: item.id, dbNumber: item.dbNumber, body: updateDetectorNetwork(network.body, item, io.get(item.id), options),
  });
  const append = (network: ParsedNetwork, item: DetectorCommunicationItem) => {
    const list = pending.get(item.dbNumber) ?? [];
    list.push(buildNetwork(network, item));
    pending.set(item.dbNumber, list);
  };

  // 就地更新已有设备。先收集非设备网络再追加设备会把 SAVE/BEC 收尾段移到调用前。
  const original = functions.map(fn => {
    const networks: ParsedNetwork[] = [];
    let insertAt = 0;
    for (const network of fn.networks) {
      if (!network.id) {
        networks.push(network);
        continue;
      }
      if (existingIds.has(network.id)) throw new Error(`STL 源码网络重复：${network.id}`);
      existingIds.add(network.id);
      const item = activeById.get(network.id);
      if (!item) removed++;
      else {
        if (item.dbNumber === fn.number) networks.push(buildNetwork(network, item));
        else append(network, item);
        updated++;
      }
      insertAt = networks.length;
    }
    return { ...fn, networks, insertAt };
  });
  for (const item of active) if (!existingIds.has(item.id)) append(template, item);
  for (const fn of original) {
    const extra = pending.get(fn.number) ?? [];
    fn.networks.splice(fn.insertAt, 0, ...extra);
    pending.delete(fn.number);
  }
  const templateFn = functions.find(fn => fn.networks.includes(template))!;
  const missing: ParsedFunction[] = [];
  for (const [number, networks] of pending) {
    generatedFunctions.push(number);
    missing.push({ ...templateFn, number, start: -1, end: -1, networks });
  }
  missing.sort((a, b) => a.number - b.number);
  for (const fn of [...original, ...missing]) {
    const count = fn.networks.filter(network => network.id).length;
    if (count > 80) throw new Error(`FC${fn.number} 网络数量 ${count} 超过 80 个容量上限`);
  }
  const output: string[] = [];
  let cursor = 0;
  for (let index = 0; index < functions.length; index++) {
    const block = functions[index];
    const moved = block.networks.some((network) => {
      const item = activeById.get(network.id);
      return item && item.dbNumber !== block.number;
    });
    output.push(...lines.slice(cursor, block.start));
    if (original[index].networks.length || !moved) output.push(...renderFunction(original[index], newline));
    cursor = block.end + 1;
  }
  output.push(...lines.slice(cursor));
  for (const fn of missing) output.push('', ...renderFunction(fn, newline));
  return { text: output.join(newline), updated, added: active.filter((item) => !existingIds.has(item.id)).length, removed, generatedFunctions };
}

function defaultDetDevice(): DeviceTypeConfig { const device = PRESET_DEVICE_TYPES.find((item) => item.name === 'DET'); if (!device) throw new Error('系统缺少 DET 设备配置'); return device; }
type DetectorTemplateKind = 'tape' | 'isolation';

const DETECTOR_TEMPLATE_CONFIG = {
  tape: {
    fileName: 'DET_TAPE_通讯点位对照表.xlsx',
    sheetName: '侦测器通讯点位对照表',
    title: 'DET_TAPE 通讯点位对照表说明',
    purpose: '用于 DET_TAPE 通讯方式的输入地址映射。A 列设备名称必须与 STEP7 通讯点表 B 列精确一致。',
    headers: ['侦测器名称', 'AI_IN', 'ALM0_IN', 'ALM1_IN', 'ALM2_IN', 'FLT_IN'],
    instructions: ['【说明行，导入时忽略】填写通讯点表 B 列的侦测器名称', 'PIW、MD 或 DBx.DBD；模式1使用', 'I位或 DBx.DBX；模式2使用', 'I位或 DBx.DBX；模式2使用', 'I位或 DBx.DBX；模式2使用', 'I位或 DBx.DBX；模式2使用'],
    rules: ['模式1仅使用 AI_IN；模式2仅使用 ALM0/1/2_IN 与 FLT_IN。', '当前模式使用的地址允许为空，空值恢复对应默认值。', '该模板第二行为说明行，导入时自动忽略；实际数据从第三行开始填写。'],
  },
  isolation: {
    fileName: 'DET_区域隔离对照表.xlsx',
    sheetName: '区域隔离对照表',
    title: 'DET 区域隔离对照表说明',
    purpose: '用于可选的 DET 区域隔离地址映射。A 列设备名称必须与 STEP7 通讯点表 B 列精确一致。',
    headers: ['侦测器名称', 'A1_ISO', 'A2_ISO', 'A1_I_ISO', 'A2_I_ISO'],
    instructions: ['【说明行，导入时忽略】填写通讯点表 B 列的侦测器名称', '完整 DBx.DBX 地址', '完整 DBx.DBX 地址', '完整 DBx.DBX 地址', '完整 DBx.DBX 地址'],
    rules: ['B:E 只接受完整 DBx.DBX 字节.位地址。', '地址为空、设备无匹配行或未导入本表时，恢复 DB5.DBX 46.0-46.3 默认地址。', '该模板第二行为说明行，导入时自动忽略；实际数据从第三行开始填写。'],
  },
} as const;

export function createDetectorTemplateWorkbook(kind: DetectorTemplateKind): XLSX.WorkBook {
  const config = DETECTOR_TEMPLATE_CONFIG[kind];
  const workbook = XLSX.utils.book_new();
  const infoRows = [[config.title, ''], ['模板用途', config.purpose], ['填写规则', config.rules[0]], ['', config.rules[1]], ['', config.rules[2]], ['注意事项', '请勿修改数据工作表第一行表头；设备名称和地址均按原始文本填写，不要添加额外空格。']];
  const infoSheet = XLSX.utils.aoa_to_sheet(infoRows);
  infoSheet['!merges'] = [XLSX.utils.decode_range('A1:B1')];
  infoSheet['!cols'] = [{ wch: 18 }, { wch: 88 }];
  infoSheet['!rows'] = [{ hpt: 28 }, { hpt: 34 }, { hpt: 34 }, { hpt: 34 }, { hpt: 34 }, { hpt: 34 }];
  for (let row = 0; row < infoRows.length; row++) for (let col = 0; col < 2; col++) {
    const cell = cellAt(infoSheet, row, col); if (!cell) continue;
    cell.s = row === 0
      ? { fill: { fgColor: { rgb: 'F97316' } }, font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 14 }, alignment: { horizontal: 'center', vertical: 'center' } }
      : { fill: { fgColor: { rgb: row % 2 === 0 ? 'FFF7ED' : 'FFFFFF' } }, font: { bold: col === 0, color: { rgb: '374151' } }, alignment: { vertical: 'center', wrapText: true }, border: { bottom: { style: 'thin', color: { rgb: 'E5E7EB' } } } };
  }
  const dataSheet = XLSX.utils.aoa_to_sheet([
    Array.from(config.headers),
    Array.from(config.instructions),
  ]);
  dataSheet['!cols'] = config.headers.map((_, index) => ({ wch: index === 0 ? 50 : 15 }));
  dataSheet['!rows'] = [{ hpt: 26 }, { hpt: 52 }];
  dataSheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(config.headers.length - 1)}1` };
  for (let col = 0; col < config.headers.length; col++) {
    const headerCell = cellAt(dataSheet, 0, col); const instructionCell = cellAt(dataSheet, 1, col);
    if (headerCell) headerCell.s = { fill: { fgColor: { rgb: 'F97316' } }, font: { bold: true, color: { rgb: 'FFFFFF' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: { top: { style: 'thin', color: { rgb: 'C2410C' } }, bottom: { style: 'thin', color: { rgb: 'C2410C' } }, left: { style: 'thin', color: { rgb: 'C2410C' } }, right: { style: 'thin', color: { rgb: 'C2410C' } } } };
    if (instructionCell) instructionCell.s = { fill: { fgColor: { rgb: 'FFF7ED' } }, font: { color: { rgb: '9A3412' }, italic: true, sz: 10 }, alignment: { horizontal: col === 0 ? 'left' : 'center', vertical: 'center', wrapText: true }, border: { bottom: { style: 'thin', color: { rgb: 'FED7AA' } }, left: { style: 'thin', color: { rgb: 'FED7AA' } }, right: { style: 'thin', color: { rgb: 'FED7AA' } } } };
  }
  XLSX.utils.book_append_sheet(workbook, dataSheet, config.sheetName);
  XLSX.utils.book_append_sheet(workbook, infoSheet, '说明');
  return workbook;
}

function downloadDetectorTemplate(kind: DetectorTemplateKind): void {
  XLSX.writeFile(createDetectorTemplateWorkbook(kind), DETECTOR_TEMPLATE_CONFIG[kind].fileName);
}

export const DetectorFCSyncTool: React.FC = () => {
  const configured = useConfigStore((state) => state.deviceTypes.find((item) => item.name === 'DET')); const det = configured || defaultDetDevice(); const presets = det.presetConfigs.length ? det.presetConfigs : defaultDetDevice().presetConfigs; const [normalPreset, setNormalPreset] = useState(det.selectedPresetName || presets[0]?.name || '单模拟量'); const [oxygenPreset, setOxygenPreset] = useState(normalPreset); const [separateOxygen, setSeparateOxygen] = useState(false); const [internal, setInternal] = useState<number>(INTERNAL_FCS[2].fc); const [slopeOxygen, setSlopeOxygen] = useState(false); const [tapeMode2, setTapeMode2] = useState(false); const [sourceKind, setSourceKind] = useState<Set<DetectorKind>>(new Set()); const sourceRef = useRef<HTMLInputElement>(null); const tableRef = useRef<HTMLInputElement>(null); const ioRef = useRef<HTMLInputElement>(null); const tapeRef = useRef<HTMLInputElement>(null); const isoRef = useRef<HTMLInputElement>(null); const pasteRef = useRef<HTMLTextAreaElement>(null); const [mode, setMode] = useState<'file' | 'paste'>('file'); const [result, setResult] = useState(''); const [error, setError] = useState(''); const [logs, setLogs] = useState<string[]>([]); const [copied, setCopied] = useState(false); const [ioSelection, setIoSelection] = useState<Step7IOListSelection>({ options: [], selectedIndex: 0 }); const [latestLog, setLatestLog] = useState<DetectorLogReference | null>(null); const [logFileError, setLogFileError] = useState('');
  const readSource = async () => { if (mode === 'paste') { const value = pasteRef.current?.value || ''; if (!value) throw new Error('请先粘贴 STL 源码'); return value; } const file = sourceRef.current?.files?.[0]; if (!file) throw new Error('请选择 STL 源码文件'); return file.text(); };
  const inspect = async () => { try { const source = await readSource(); setSourceKind(analyzeDetectorSource(source).kinds); setError(''); } catch (caught) { setSourceKind(new Set()); setError(caught instanceof Error ? caught.message : '源码分析失败'); } };
  const process = async () => {
    setError(''); setLogs([]); setCopied(false); setLatestLog(null); setLogFileError('');
    const logDetails = [`IOTagGen - DET 侦测器处理块`, `执行时间：${new Date().toLocaleString()}`, `普通 DET 预设：${normalPreset}`, `氧气 DET 预设：${separateOxygen ? oxygenPreset : normalPreset}`, `内部 FC：FC${internal}`, `氧气斜率专属 FC：${slopeOxygen ? '启用' : '未启用'}`, `TAPE 模式2：${tapeMode2 ? '启用' : '未启用'}`, ''];
    const saveLog = async (content: string) => {
      try { setLatestLog(await createDetectorLog(content)); }
      catch (caught) { setLogFileError(caught instanceof Error ? caught.message : '详细日志文件写入失败'); }
    };
    try {
      const source = await readSource(); const kinds = analyzeDetectorSource(source).kinds; const isTape = kinds.has('tape');
      const tableFile = tableRef.current?.files?.[0]; const ioFile = ioRef.current?.files?.[0];
      logDetails.push(`STL 来源：${mode === 'file' ? sourceRef.current?.files?.[0]?.name || '未选择' : '粘贴内容'}`, `通讯点表：${tableFile?.name || '未选择'}`, `IO-List：${isTape ? 'TAPE 不使用' : ioFile?.name || '未选择'}`);
      if (!tableFile) throw new Error('请选择 STEP7 通讯点表'); if (!isTape && !ioFile) throw new Error('普通 DET/DET_O2 必须选择 IO-List');
      const commWb = XLSX.read(await tableFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true }); restoreImportedStrikethrough(commWb);
      const allCommunication = readDetectorCommunicationWorkbook(commWb); const communication = new Map([...allCommunication].filter(([, item]) => kinds.has(item.kind)));
      const configByKind = { normal: { ...det, selectedPresetName: normalPreset }, oxygen: { ...det, selectedPresetName: separateOxygen ? oxygenPreset : normalPreset } };
      let io = new Map<string, DetectorIoItem>();
      if (!isTape && ioFile) {
        const ioWb = XLSX.read(await ioFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true }); restoreImportedStrikethrough(ioWb);
        const effectiveSelection = ioSelection.options.length ? ioSelection : { options: getStep7IOPLCOptions(ioWb), selectedIndex: 0 };
        if (effectiveSelection.error) throw new Error(effectiveSelection.error);
        logDetails.push(`IO-List PLC：${effectiveSelection.options[effectiveSelection.selectedIndex]?.label || '未选择'}`);
        io = readDetectorIoWorkbook(ioWb, communication, configByKind, getStep7IOAllowedSheets(ioWb, effectiveSelection));
      }
      let tape: Map<string, TapeItem> | undefined;
      if (isTape) { const file = tapeRef.current?.files?.[0]; if (!file) throw new Error('DET_TAPE 必须导入通讯点位对照表'); logDetails.push(`TAPE 对照表：${file.name}`); const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true }); restoreImportedStrikethrough(wb); tape = readTapeWorkbook(wb, communication); }
      let isolation: Map<string, IsolationItem> | undefined;
      const isoFile = isoRef.current?.files?.[0];
      if (isoFile) { logDetails.push(`区域隔离表：${isoFile.name}`); const wb = XLSX.read(await isoFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true }); restoreImportedStrikethrough(wb); isolation = readIsolationWorkbook(wb, communication); }
      const selected = INTERNAL_FCS.find((item) => item.fc === internal)!;
      const processed = processDetectorSource(source, communication, io, { internalFc: selected.fc, lauCount: selected.lau, geCount: selected.ge, normalPreset, oxygenPreset: separateOxygen ? oxygenPreset : normalPreset, slopeOxygen, tapeMode2, tape, isolation });
      setResult(processed.text);
      const warnings = [...new Set([...io.values()].flatMap((item) => item.warnings))];
      const summary = [`处理类型：${[...kinds].join('、')}`, isTape ? 'TAPE 通讯方式未读取 IO-List，TITLE 注释使用通讯表 B 列' : 'IO-List 匹配完成', ...warnings.map((warning) => `警告：${warning}`), `更新网络 ${processed.updated} 个，扩展 ${processed.added} 个，删除 ${processed.removed} 个`, processed.generatedFunctions.length ? `新增外层 FC：${processed.generatedFunctions.map((number) => `FC${number}`).join('、')}` : '未新增外层 FC'];
      setLogs(summary);
      await saveLog([...logDetails, '处理结果：成功', ...summary, '', '详细日志仅记录输入文件名、处理配置、校验警告和统计信息，不包含输入文件内容。'].join('\r\n'));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'DET 处理失败'; setResult(''); setError(message); setLogs([`处理失败：${message}`]);
      await saveLog([...logDetails, '处理结果：失败', `错误信息：${message}`].join('\r\n'));
    }
  };
const clear = () => { [sourceRef, tableRef, ioRef, tapeRef, isoRef].forEach((ref) => { if (ref.current) ref.current.value = ''; }); if (pasteRef.current) pasteRef.current.value = ''; setSourceKind(new Set()); setResult(''); setError(''); setLogs([]); setCopied(false); setLatestLog(null); setLogFileError(''); setIoSelection({ options: [], selectedIndex: 0 }); };
return <div className="space-y-5"><div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300"><Info size={18} className="text-orange-400 flex-shrink-0" /><p>普通 DET 与 DET_O2 可混合处理；DET_TAPE 必须单独处理。普通/O2 按预设读取 IO-List J 列 I 位地址并转换为 DB3。故障 _SF → FLT_IN（L0.0），预报警 _A0 → ALM0_IN（L0.1），一段 _A1 → ALM1_IN（L0.2），二段 _A2 → ALM2_IN（L0.3）。未启用或缺失的报警点使用 DB5.DBX 0.0，预设要求的点位缺失时记录警告。TAPE 通讯方式不读取 IO-List，TITLE 注释直接使用通讯表 B 列；外层 FC、结构体 DB 和 SPN 地址均取通讯表 F 列，缺失外层 FC 时从上传源码模板扩展，每个 FC 最多 80 个网络。</p></div><div className="grid grid-cols-1 lg:grid-cols-3 gap-4"><div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileText size={16} className="text-orange-400" />STL 源码</label><div className="inline-flex bg-gray-800 border border-gray-600 rounded p-0.5"><button onClick={() => setMode('file')} className={`px-3 py-1 text-xs rounded ${mode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>文件</button><button onClick={() => setMode('paste')} className={`px-3 py-1 text-xs rounded ${mode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>粘贴</button></div><input ref={sourceRef} onChange={() => void inspect()} type="file" accept=".txt,.stl" className={`${mode === 'file' ? 'block' : 'hidden'} w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white`} /><textarea ref={pasteRef} onBlur={() => void inspect()} className={`${mode === 'paste' ? 'block' : 'hidden'} w-full h-40 bg-gray-900 border border-gray-600 rounded p-3 text-xs text-gray-200 font-mono`} /></div><div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />STEP7 通讯点表</label><input ref={tableRef} type="file" accept=".xlsx,.xls" className="block w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white" /><label className="flex items-center gap-2 text-xs text-gray-300">DET_TAPE 对照表<input ref={tapeRef} type="file" accept=".xlsx,.xls" disabled={!sourceKind.has('tape')} /></label><button onClick={() => downloadDetectorTemplate('tape')} className="text-xs text-orange-300">下载 TAPE 模板</button></div><div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />IO-List Excel <span className="text-xs text-gray-500">（普通/O2 必需，TAPE 不使用）</span></label><Step7IOListPicker inputRef={ioRef} selection={ioSelection} onSelectionChange={setIoSelection} disabled={sourceKind.has('tape')} hideLabel /><label className="flex items-center gap-2 text-xs text-gray-300">区域隔离对照表（可选）<input ref={isoRef} type="file" accept=".xlsx,.xls" /></label><button onClick={() => downloadDetectorTemplate('isolation')} className="text-xs text-orange-300">下载隔离模板</button></div></div><div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs"><label className="space-y-1 text-gray-300">内部 FC<select value={internal} onChange={(event) => setInternal(Number(event.target.value))} className="w-full bg-gray-800 border border-gray-600 rounded px-2 py-1.5 text-white">{INTERNAL_FCS.map((item) => <option key={item.fc} value={item.fc}>{item.name} / FC{item.fc}（LAU {item.lau}，GE {item.ge}）</option>)}</select></label><label className="space-y-1 text-gray-300">DET 预设<select value={normalPreset} onChange={(event) => { setNormalPreset(event.target.value); if (!separateOxygen) setOxygenPreset(event.target.value); }} className="w-full bg-gray-800 border border-gray-600 rounded px-2 py-1.5 text-white">{presets.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label><label className="space-y-1 text-gray-300">氧气 DET 预设<select value={oxygenPreset} disabled={!separateOxygen} onChange={(event) => setOxygenPreset(event.target.value)} className="w-full bg-gray-800 border border-gray-600 rounded px-2 py-1.5 text-white">{presets.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select><span className="flex items-center gap-2"><input type="checkbox" checked={separateOxygen} onChange={(event) => setSeparateOxygen(event.target.checked)} />氧气预设分离</span></label><div className="space-y-2 text-gray-300"><label className="flex items-center gap-2"><input type="checkbox" checked={slopeOxygen} onChange={(event) => setSlopeOxygen(event.target.checked)} />使用带斜率专属 FC（O2/FC109）</label><label className="flex items-center gap-2"><input type="checkbox" disabled={!sourceKind.has('tape')} checked={tapeMode2} onChange={(event) => setTapeMode2(event.target.checked)} />通讯侦测器模式2（TAPE）</label></div></div><div className="flex flex-wrap gap-3"><button onClick={clear} className="flex items-center gap-2 px-3 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white"><Trash2 size={16} />清除</button><button onClick={() => void process()} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Play size={16} />生成 DET 网络</button>{result && <><button onClick={() => void navigator.clipboard.writeText(result).then(() => setCopied(true))} className="flex items-center gap-2 px-4 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button><button onClick={() => { const url = URL.createObjectURL(new Blob([result], { type: 'text/plain;charset=utf-8' })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'DET_FC.txt'; anchor.click(); URL.revokeObjectURL(url); }} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Download size={16} />下载 TXT</button></>}</div>{error && <div className="flex gap-2 p-3 bg-red-900/30 border border-red-500/40 rounded text-red-300 text-sm whitespace-pre-wrap"><AlertCircle size={16} />{error}</div>}{logs.length > 0 && <div className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 space-y-1">{logs.map((log, index) => <div key={index} className={log.startsWith('警告：') ? 'text-amber-300' : undefined}>{log}</div>)}</div>} {latestLog && <div className="flex flex-wrap items-center gap-3 rounded border border-gray-700 bg-gray-800 p-3 text-xs"><button onClick={() => void openDetectorLog(latestLog).catch((caught) => setLogFileError(caught instanceof Error ? caught.message : '日志打开失败'))} className="flex items-center gap-2 rounded bg-gray-700 px-3 py-2 text-white"><FileText size={15} />打开详细日志</button><span className="break-all text-gray-400">{latestLog.filePath || latestLog.fileName}</span></div>}{logFileError && <div className="text-xs text-amber-300">详细日志：{logFileError}</div>} {result && <pre className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 font-mono max-h-96 overflow-auto whitespace-pre-wrap">{result.slice(0, 2500)}{result.length > 2500 ? '\n...' : ''}</pre>}</div>;
};
