import React, { useRef, useState } from 'react';
import { PRESET_DEVICE_TYPES } from '../../types';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../BusyInteractionGuard';
import { STEP7_BLOCKS, renumberStep7Call, mappedStep7DbNumber, inStep7Range } from './Step7BlockNumbers';
import * as XLSX from 'xlsx-js-style';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Play,
  Trash2,
} from 'lucide-react';
import {
  IO_DETAIL_COLUMNS,
  IO_WORKBOOK_TEMPLATE,
  isIODetailHeaderRow,
  validateIOWorkbookTemplate,
} from '../../export/template/WorkbookTemplateContract';
import {
  getExcelCellString,
  hasExcelCellStrikethrough,
  restoreImportedStrikethrough,
} from '../../export/tools/ExcelCellUtils';
import { GE_COMMUNICATION_SHEET_KEYWORDS, isGECommunicationSheetName } from './Step7DeviceSheetUtils';
import { Step7IOListPicker, type Step7IOListSelection, getStep7IOAllowedSheets, getStep7IOPLCOptions } from './Step7IOListContext';

export type GEIsolationKind = 'gas' | 'valve' | 'fan' | 'access' | 'broadcast';
export type GECategory = 'ge' | 'fan' | 'access' | 'broadcast';

export interface GECommunicationItem {
  id: string;
  tag: string;
  dbNumber: number;
  category: GECategory;
  functionNumber: number;
  cancelled: boolean;
  sheetName: string;
}

export interface GECommunicationResult {
  items: Map<string, GECommunicationItem>;
  matchedSheets: string[];
}

interface GEIoItem {
  id: string;
  tag: string;
  equipment: string;
  location: string;
  isolation?: GEIsolationKind;
  reason?: string;
  qAddress: string;
  description: string;
}

/** Normalize legacy tag formatting before comparing communication and IO tables. */
function normalizeTagName(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, '').replace(/-/g, '_').toUpperCase();
}

interface NetworkBlock {
  start: number;
  end: number;
  id: string;
  body: string;
}

interface FunctionBlock {
  number: number;
  start: number;
  end: number;
  prefix: string[];
  tail: string[];
  networks: NetworkBlock[];
}

interface ProcessResult {
  text: string;
  updated: number;
  added: number;
  removed: number;
  generatedFunctions: number[];
}

const ISOLATION_OPTIONS: Array<{ value: GEIsolationKind; label: string; address: string }> = [
  { value: 'valve', label: '阀箱', address: 'DB5.DBX 4.4' },
  { value: 'gas', label: '气柜', address: 'DB5.DBX 4.2' },
  { value: 'fan', label: '风机', address: 'DB5.DBX 3.2' },
  { value: 'access', label: '门禁', address: 'DB5.DBX 3.0' },
  { value: 'broadcast', label: '广播', address: 'DB5.DBX 3.4' },
];

export const GE_STRUCTURES_PER_FC = 300;

function getSheetCategory(sheetName: string): GECategory | null {
  const normalized = sheetName.trim().toUpperCase();
  if (normalized.includes('风机')) return 'fan';
  if (normalized.includes('门禁')) return 'access';
  if (normalized.includes('广播')) return 'broadcast';
  return isGECommunicationSheetName(normalized) ? 'ge' : null;
}

function getIdPattern(category: GECategory): RegExp {
  if (category === 'ge') return /^GE\d{4}$/i;
  if (category === 'fan') return /^FAN\d{3}$/i;
  if (category === 'access') return /^(?:MJ|ACS)\d{3}$/i;
  return /^(?:GB|PA|PAS)\d{3}$/i;
}

function getIdCategory(id: string): GECategory | null {
  if (/^GE\d{4}$/i.test(id)) return 'ge';
  if (/^FAN\d{3}$/i.test(id)) return 'fan';
  if (/^(?:MJ|ACS)\d{3}$/i.test(id)) return 'access';
  if (/^(?:GB|PA|PAS)\d{3}$/i.test(id)) return 'broadcast';
  return null;
}

function getFunctionNumber(id: string, category: GECategory): number {
  if (category === 'ge') {
    const number = STEP7_BLOCKS.ge.first + Math.floor((Number(id.slice(2)) - 1) / GE_STRUCTURES_PER_FC);
    if (number > STEP7_BLOCKS.ge.last) throw new Error(`${id} 超出 GE 外层 FC221–250 的分配范围`);
    return number;
  }
  if (category === 'fan') return STEP7_BLOCKS.ge.fan;
  if (category === 'access') return STEP7_BLOCKS.ge.access;
  return STEP7_BLOCKS.ge.broadcast;
}

const presetIsolation = new Map<string, GEIsolationKind>();
const isolationByPresetId: Record<string, GEIsolationKind> = {
  vdb: 'valve', vmb: 'valve', vdp: 'valve', vmp: 'valve', 'gas-cabinet': 'gas',
  eef: 'fan', acs: 'access', pa: 'broadcast',
};
for (const device of PRESET_DEVICE_TYPES) {
  const kind = isolationByPresetId[device.id];
  if (!kind || device.isCustom) continue;
  for (const name of [device.name, ...device.aliases]) presetIsolation.set(normalizeTagName(name), kind);
}

const geTagPart = new RegExp('^(' + GE_COMMUNICATION_SHEET_KEYWORDS.join('|') + ')(?:\\d[A-Z0-9]*)?$');

function inferIsolation(item: GECommunicationItem, equipment: string): Pick<GEIoItem, 'isolation' | 'reason'> {
  const fromEquipment = presetIsolation.get(normalizeTagName(equipment));
  // 明确填写的非预设类型不能因名称中恰好有 VMB、GC 等字样而自动写入地址。
  if (equipment && !fromEquipment) return { reason: '非预设隔离类型，请手动指定' };
  const kinds = new Set<GEIsolationKind>();
  if (fromEquipment) kinds.add(fromEquipment);
  if (item.category !== 'ge') kinds.add(item.category);
  else {
    for (const part of item.tag.normalize('NFKC').toUpperCase().split(/[^A-Z0-9]+/)) {
      // 编号以数字开头，可混合字母，避免将 GROUP01 等普通单词误认成 GR。
      const match = geTagPart.exec(part);
      const kind = match && presetIsolation.get(match[1]);
      if (kind) kinds.add(kind);
    }
  }
  if (!kinds.size) return { reason: 'Q 列为空，标签无法识别' };
  if (kinds.size > 1) {
    return { reason: '隔离类型冲突：' + ISOLATION_OPTIONS.filter(o => kinds.has(o.value)).map(o => o.label).join('、') };
  }
  return { isolation: [...kinds][0] };
}

function getIsolationAddress(kind: GEIsolationKind): string {
  const option = ISOLATION_OPTIONS.find(entry => entry.value === kind);
  if (!option) throw new Error('隔离类型无效');
  return option.address.replace(' ', '    ');
}

function getPrefix(id: string): string {
  return id.match(/^[A-Z]+/i)?.[0].toUpperCase() || '';
}

function validateContinuousIds(items: GECommunicationItem[]): void {
  const groups = new Map<string, number[]>();
  for (const item of items) {
    const prefix = getPrefix(item.id);
    const values = groups.get(prefix) || [];
    values.push(Number(item.id.slice(prefix.length)));
    groups.set(prefix, values);
  }
  for (const [prefix, values] of groups) {
    const sorted = [...values].sort((a, b) => a - b);
    for (let index = 0; index < sorted.length; index++) {
      if (sorted[index] !== index + 1) {
        throw new Error(`通讯点表 ${prefix} 编号必须从 ${prefix}${String(1).padStart(prefix === 'GE' ? 4 : 3, '0')} 开始连续，不能缺少中间编号`);
      }
    }
  }
}

export function readGECommunicationWorkbook(
  workbook: XLSX.WorkBook,
  allowedCategories?: ReadonlySet<GECategory>,
): GECommunicationResult {
  const matchedSheets = workbook.SheetNames.filter((sheetName) => {
    const category = getSheetCategory(sheetName);
    return category !== null && (!allowedCategories || allowedCategories.has(category));
  });
  if (!matchedSheets.length) throw new Error('通讯点表中未找到 GE、风机、门禁或广播工作表');

  const items = new Map<string, GECommunicationItem>();
  for (const sheetName of matchedSheets) {
    const category = getSheetCategory(sheetName)!;
    const sheet = workbook.Sheets[sheetName];
    if (getExcelCellString(sheet?.B2) !== 'IO-LIST-Tagname' || getExcelCellString(sheet?.C2) !== 'PLC-Tagname') {
      throw new Error(`${sheetName} 表头错误：B2 必须为 IO-LIST-Tagname，C2 必须为 PLC-Tagname`);
    }
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    const idPattern = getIdPattern(category);
    for (let row = 2; row <= range.e.r; row++) {
      const cell = (column: number) => sheet[XLSX.utils.encode_cell({ r: row, c: column })];
      const rawId = getExcelCellString(cell(2));
      if (!rawId || rawId.toUpperCase() === 'SPARE') continue;
      if (!idPattern.test(rawId)) {
        throw new Error(`${sheetName} 第 ${row + 1} 行 PLC-Tagname 格式错误：${rawId}`);
      }
      const id = rawId.toUpperCase();
      if (items.has(id)) throw new Error(`通讯点表 PLC-Tagname 重复：${id}`);
      const tagCell = cell(1);
      const tag = getExcelCellString(tagCell);
      const cancelled = !tag || hasExcelCellStrikethrough(tagCell);
      let dbNumber = 0;
      if (!cancelled) {
        const dbText = getExcelCellString(cell(3));
        const dbMatch = dbText.match(/^DB\s*(\d+)(?:\s*-\s*\d+)?$/i);
        if (!dbMatch) throw new Error(`${sheetName}!D${row + 1} 必须为 DB 编号或 DB号-偏移，实际为 ${dbText || '空'}`);
        dbNumber = mappedStep7DbNumber(category === 'access' ? 'MJ' : category === 'broadcast' ? 'PA' : category, Number(dbMatch[1]));
      }
      const functionNumber = getFunctionNumber(id, category);
      if (!cancelled) {
        const range = category === 'ge' ? [STEP7_BLOCKS.ge.first, STEP7_BLOCKS.ge.last] as const
          : [STEP7_BLOCKS.ge[category], STEP7_BLOCKS.ge[category]] as const;
        if (!inStep7Range(dbNumber, range) &&
            (category === 'ge' || !inStep7Range(dbNumber, [214, 219]))) {
          throw new Error(`${sheetName}!D${row + 1}（${id}）的 DB${dbNumber} 不在该设备类别的新版号段内，请更新通讯点表`);
        }
        if (category === 'ge' && dbNumber !== functionNumber) {
          throw new Error(`${sheetName}!D${row + 1}（${id}）填写了 DB${dbNumber}，按每 300 个结构体分组应使用 DB${functionNumber}`);
        }
      }
      items.set(id, {
        id,
        tag,
        dbNumber,
        category,
        functionNumber,
        cancelled,
        sheetName,
      });
    }
  }

  validateContinuousIds([...items.values()]);
  const activeTags = new Map<string, string>();
  for (const item of items.values()) {
    if (item.cancelled) continue;
    const existing = activeTags.get(item.tag);
    if (existing) throw new Error(`通讯点表 IO-LIST-Tagname 重复：${item.tag}（${existing}、${item.id}）`);
    activeTags.set(item.tag, item.id);
  }
  return {
    items,
    matchedSheets,
  };
}

function formatQAddress(value: string): string {
  const match = value.trim().match(/^Q(\d+)\.(\d+)$/i);
  if (!match || Number(match[1]) > 8192 || Number(match[2]) > 7) {
    throw new Error(`IO 地址格式错误：${value}，必须为 Q0.0 至 Q8192.7 的绝对地址`);
  }
  return `DB4.DBX${match[1].padStart(5, ' ')}.${match[2]}`;
}

export function readGEIoWorkbook(
  workbook: XLSX.WorkBook,
  communication: Map<string, GECommunicationItem>,
  allowedSheets?: Set<string>,
): Map<string, GEIoItem> {
  const templateErrors = validateIOWorkbookTemplate(workbook);
  if (templateErrors.length) throw new Error(`IO-List 格式与预定义格式不一致：\n${templateErrors.join('\n')}`);

  const expectedTags = new Map<string, string>();
  for (const item of communication.values()) {
    if (item.cancelled) continue;
    const key = normalizeTagName(item.tag);
    const existing = expectedTags.get(key);
    if (existing && existing !== item.id) {
      throw new Error(`通讯表 IO-LIST-Tagname 归一化后重复：${item.tag}`);
    }
    expectedTags.set(key, item.id);
  }

  type IoRow = {
    sheetName: string;
    rowNumber: number;
    tagName: string;
    equipment: string;
    equipmentId: string;
    qAddress: string;
    description: string;
    cancelled: boolean;
  };
  const ioRows: IoRow[] = [];
  for (const sheetName of workbook.SheetNames) {
    if (IO_WORKBOOK_TEMPLATE.fixedSheets.includes(sheetName as typeof IO_WORKBOOK_TEMPLATE.fixedSheets[number])) continue;
    if (allowedSheets && !allowedSheets.has(sheetName)) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    for (let row = range.s.r; row <= range.e.r; row++) {
      if (isIODetailHeaderRow(sheet, row)) continue;
      const cell = (column: number) => sheet[XLSX.utils.encode_cell({ r: row, c: column })];
      const tagName = getExcelCellString(cell(IO_DETAIL_COLUMNS.tagName.index));
      const equipmentId = getExcelCellString(cell(IO_DETAIL_COLUMNS.equipmentId.index));
      if (!tagName && !equipmentId) continue;
      const cancelled = Array.from(
        { length: IO_DETAIL_COLUMNS.equipmentId.index - IO_DETAIL_COLUMNS.tagName.index + 1 },
        (_, offset) => cell(IO_DETAIL_COLUMNS.tagName.index + offset),
      ).some(hasExcelCellStrikethrough);
      ioRows.push({
        sheetName,
        rowNumber: row + 1,
        tagName,
        equipment: getExcelCellString(cell(IO_DETAIL_COLUMNS.equipment.index)),
        equipmentId,
        qAddress: getExcelCellString(cell(IO_DETAIL_COLUMNS.ioAddress.index)),
        description: getExcelCellString(cell(IO_DETAIL_COLUMNS.description.index)).replace(/\r?\n/g, ' '),
        cancelled,
      });
    }
  }

  const byTag = new Map<string, IoRow[]>();
  const byEquipment = new Map<string, IoRow[]>();
  for (const row of ioRows) {
    if (row.tagName) {
      const key = normalizeTagName(row.tagName);
      byTag.set(key, [...(byTag.get(key) || []), row]);
    }
    if (row.equipmentId) {
      const key = normalizeTagName(row.equipmentId);
      byEquipment.set(key, [...(byEquipment.get(key) || []), row]);
    }
  }

  const result = new Map<string, GEIoItem>();
  const matchedRows = new Set<string>();
  for (const item of communication.values()) {
    if (item.cancelled) continue;
    const normalizedTag = normalizeTagName(item.tag);
    const directCandidates = byTag.get(normalizedTag) || [];
    const fallbackCandidates = byEquipment.get(normalizedTag) || [];
    const candidates = directCandidates.length ? directCandidates : fallbackCandidates;
    const usingEquipmentFallback = !directCandidates.length && fallbackCandidates.length > 0;
    if (candidates.length > 1) {
      const source = candidates.map((row) => `${row.sheetName} 第 ${row.rowNumber} 行`).join('、');
      throw new Error(`IO-List ${usingEquipmentFallback ? 'R 列设备名称' : 'O 列 TagName'} 重复：${item.tag}（${source}）`);
    }
    const row = candidates[0];
    if (!row) continue;
    const rowKey = `${row.sheetName}:${row.rowNumber}`;
    if (matchedRows.has(rowKey)) throw new Error(`IO-List 点位被多个通讯点重复匹配：${item.tag}`);
    if (row.cancelled) {
      throw new Error(`IO-List 点位 ${row.tagName || row.equipmentId} 的 O:R 存在删除线，已中止生成`);
    }
    result.set(item.id, {
      id: item.id,
      tag: item.tag,
      equipment: row.equipment,
      location: `${row.sheetName}!${XLSX.utils.encode_cell({ r: row.rowNumber - 1, c: IO_DETAIL_COLUMNS.equipment.index })}`,
      ...inferIsolation(item, row.equipment),
      qAddress: formatQAddress(row.qAddress),
      description: row.description,
    });
    matchedRows.add(rowKey);
  }
  const missing = [...communication.values()]
    .filter((item) => !item.cancelled && !result.has(item.id))
    .map((item) => `${item.id}：${item.tag}`);
  if (missing.length) {
    throw new Error(`IO-List O 列（必要时按 R 列设备名称回退）缺少以下通讯点，已中止生成：\n${missing.slice(0, 20).join('\n')}${missing.length > 20 ? `\n...其余 ${missing.length - 20} 项` : ''}`);
  }
  return result;
}

function isSupportedId(id: string): boolean {
  return /^(?:GE\d{4}|FAN\d{3}|(?:MJ|ACS)\d{3}|(?:GB|PA|PAS)\d{3})$/i.test(id);
}

function parseFunctions(lines: string[], newline: string): FunctionBlock[] {
  const functions: FunctionBlock[] = [];
  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].match(/^\s*FUNCTION\s+FC\s+(\d+)\s*:/i);
    if (!match) continue;
    const relativeEnd = lines.slice(index + 1).findIndex((line) => /^\s*END_FUNCTION\s*$/i.test(line));
    const end = relativeEnd < 0 ? -1 : index + relativeEnd + 1;
    if (end < 0) throw new Error(`FC${match[1]} 缺少 END_FUNCTION`);
    const networks: NetworkBlock[] = [];
    for (let networkStart = index + 1; networkStart < end; networkStart++) {
      if (!/^\s*NETWORK\s*$/i.test(lines[networkStart])) continue;
      let networkEnd = networkStart + 1;
      while (networkEnd < end && !/^\s*NETWORK\s*$/i.test(lines[networkEnd])) networkEnd++;
      const body = lines.slice(networkStart, networkEnd).join(newline);
      const hasGeParameter = /\bGE\s*:=/i.test(body);
      const geReference = body.match(/\bGE\s*:=\s*DB(\d+)\.([A-Za-z0-9_]+)/i);
      if (hasGeParameter && !geReference) throw new Error(`FC${match[1]} 的网络存在无法解析的 GE 结构体引用`);
      const id = geReference?.[2]?.toUpperCase() || '';
      if (id && !isSupportedId(id)) throw new Error(`FC${match[1]} 的 GE 参数结构体编号格式错误：${id}`);
      if (id) {
        const calls = [...body.matchAll(/CALL\s+FC\s+(\d+)\s*\(/gi)];
        const acceptedCalls: readonly number[] = [STEP7_BLOCKS.ge.inner, STEP7_BLOCKS.ge.legacyInner];
        if (calls.length !== 1 || !acceptedCalls.includes(Number(calls[0]?.[1]))) {
          throw new Error(`${id} 网络必须且只能包含一个 CALL FC ${STEP7_BLOCKS.ge.inner}（兼容旧 FC${STEP7_BLOCKS.ge.legacyInner}）`);
        }
      }
      networks.push({ start: networkStart, end: networkEnd, id, body });
      networkStart = networkEnd - 1;
    }
    const firstNetwork = networks[0]?.start ?? end;
    const lastNetworkEnd = networks[networks.length - 1]?.end ?? end;
    functions.push({
      number: Number(match[1]),
      start: index,
      end,
      prefix: lines.slice(index, firstNetwork),
      tail: lines.slice(lastNetworkEnd, end + 1),
      networks,
    });
    index = end;
  }
  if (!functions.length) throw new Error('STL 源文件中未找到 FUNCTION FC ... END_FUNCTION');
  const duplicates = functions.map((block) => block.number).filter((number, index, all) => all.indexOf(number) !== index);
  if (duplicates.length) throw new Error(`STL 源文件外层 FC 编号重复：${[...new Set(duplicates)].join('、')}`);
  return functions;
}

function getCategoriesFromFunctions(functions: FunctionBlock[]): Set<GECategory> {
  const categories = new Set<GECategory>();
  for (const block of functions) {
    for (const network of block.networks) {
      const category = getIdCategory(network.id);
      if (category) categories.add(category);
    }
  }
  if (!categories.size) throw new Error('STL 源文件中未找到 GE、风机、门禁或广播网络');
  return categories;
}

export function getGESourceCategories(source: string): Set<GECategory> {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  return getCategoriesFromFunctions(parseFunctions(source.split(/\r?\n/), newline));
}

function replaceLocalInput(block: string, id: string, localBit: '0.0' | '0.1', address: string): string {
  // STEP7 也可直接在 CALL 中填写绝对地址，此时不应搜索或改写其他局部位。
  const name = localBit === '0.0' ? 'ISO1' : 'ISO2';
  const param = new RegExp('^([ \\t]*' + name + '[ \\t]*:=[ \\t]*)([^,\\r\\n]+)(?=[ \\t]*,)', 'gim');
  const matches = [...block.matchAll(param)];
  if (matches.length > 1) throw new Error(id + ' 网络重复指定 ' + name);
  if (matches.length) {
    const value = matches[0][2].trim();
    if (/^DB\d+\.DBX\s*\d+\.[0-7]$/i.test(value)) return block.replace(param, '$1' + address);
    if (value.toUpperCase().replace(/\s+/g, '') !== 'L' + localBit) throw new Error(id + ' 的 ' + name + ' 接口无法确认');
  }
  const escapedLocalBit = localBit.replace('.', '\\.');
  const pattern = new RegExp(`(^\\s*A\\s+)DB\\d+\\.DBX\\s+\\d+\\.\\d+[^;\\r\\n]*;[^\\r\\n]*(\\r?\\n\\s*=\\s*L\\s+${escapedLocalBit}\\s*;)`, 'im');
  if (!pattern.test(block)) throw new Error(`${id} 网络缺少写入 L ${localBit} 的绝对地址输入`);
  return block.replace(pattern, `$1${address};$2`);
}

function updateNetwork(
  source: string,
  item: GECommunicationItem,
  ioItem: GEIoItem,
  selections: Readonly<IsolationSelections>,
): string {
  const isolation = ioItem.isolation ?? selections[item.id];
  if (!isolation) throw new Error(item.id + ' 尚未选择设备隔离类型');
  const calls = [...source.matchAll(/CALL\s+FC\s+(\d+)\s*\(/gi)];
  const acceptedCalls: readonly number[] = [STEP7_BLOCKS.ge.inner, STEP7_BLOCKS.ge.legacyInner];
  if (calls.length !== 1 || !acceptedCalls.includes(Number(calls[0]?.[1]))) {
    throw new Error(`${item.id} 网络必须且只能包含一个 CALL FC 210（兼容旧 FC${STEP7_BLOCKS.ge.legacyInner}）`);
  }
  let updated = renumberStep7Call(source, STEP7_BLOCKS.ge.inner, STEP7_BLOCKS.ge.legacyInner);
  if (!/^TITLE\s*=.*$/im.test(updated)) throw new Error(`${item.id} 网络缺少 TITLE`);
  updated = updated.replace(/^TITLE\s*=.*$/im, `TITLE =${item.id}${ioItem.description ? `  //${ioItem.description}` : ''}`);
  updated = replaceLocalInput(updated, item.id, '0.0', 'DB5.DBX    3.6');
  updated = replaceLocalInput(updated, item.id, '0.1', getIsolationAddress(isolation));

  const qPattern = /(^\s*Q\s*:=\s*)DB\d+\.DBX\s+\d+\.\d+(\s*,\s*$)/im;
  if (!qPattern.test(updated)) throw new Error(`${item.id} 网络 Q 参数不是 DBx.DBX 字节.位绝对地址`);
  updated = updated.replace(qPattern, `$1${ioItem.qAddress}$2`);

  const gePattern = /(GE\s*:=\s*)DB\d+\.[A-Za-z0-9_]+(\s*\);)/i;
  if (!gePattern.test(updated)) throw new Error(`${item.id} 网络缺少 GE := DBx.结构体 参数`);
  return updated.replace(gePattern, `$1DB${item.dbNumber}.${item.id}$2`);
}

function renderFunction(template: FunctionBlock, functionNumber: number, networks: string[], newline: string): string {
  const prefix = template.prefix.map((line, index) => index === 0
    ? line.replace(/(FUNCTION\s+FC\s+)\d+/i, `$1${functionNumber}`)
    : line);
  return [...prefix, ...networks.flatMap((network) => network.split(newline)), ...template.tail].join(newline);
}

export function processGESource(
  source: string,
  communication: Map<string, GECommunicationItem>,
  ioItems: Map<string, GEIoItem>,
  selections: Readonly<IsolationSelections> = {},
): ProcessResult {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const functions = parseFunctions(lines, newline);
  const sourceCategories = getCategoriesFromFunctions(functions);
  const scopedCommunication = new Map(
    [...communication].filter(([, item]) => sourceCategories.has(item.category)),
  );
  const templateFunction = functions.find((block) => block.networks.some((network) => isSupportedId(network.id)));
  const templateNetwork = templateFunction?.networks.find((network) => isSupportedId(network.id));
  if (!templateFunction || !templateNetwork) throw new Error('STL 源文件中未找到可复用的 GE/FAN/门禁/广播网络模板');

  const sourceIds = new Set<string>();
  const originalTemplates = new Map<string, string>();
  for (const block of functions) {
    for (const network of block.networks) {
      if (!isSupportedId(network.id)) continue;
      if (sourceIds.has(network.id)) throw new Error(`STL 源文件网络重复：${network.id}`);
      sourceIds.add(network.id);
      originalTemplates.set(network.id, network.body);
    }
  }

  const desiredByFunction = new Map<number, GECommunicationItem[]>();
  for (const item of scopedCommunication.values()) {
    if (item.cancelled) continue;
    const values = desiredByFunction.get(item.functionNumber) || [];
    values.push(item);
    desiredByFunction.set(item.functionNumber, values);
  }

  const activeItems = [...scopedCommunication.values()].filter((item) => !item.cancelled);
  const updatedCount = activeItems.filter((item) => sourceIds.has(item.id)).length;
  const addedCount = activeItems.length - updatedCount;
  const removedCount = [...sourceIds].filter((id) => !scopedCommunication.has(id) || scopedCommunication.get(id)?.cancelled).length;

  const existingByNumber = new Map(functions.map((block) => [block.number, block]));
  const renderedByExisting = new Map<number, string>();
  for (const block of functions) {
    const desired = desiredByFunction.get(block.number) || [];
    const hasDeviceNetworks = block.networks.some((network) => isSupportedId(network.id));
    const hasOtherNetworks = block.networks.some((network) => !isSupportedId(network.id));
    if (desired.length && (!hasDeviceNetworks || (hasOtherNetworks && block.networks.some(
      (network) => isSupportedId(network.id) && getIdCategory(network.id) !== desired[0].category,
    )))) {
      throw new Error(`目标外层 FC${block.number} 已在源码中占用，无法分配给 ${desired[0].id}`);
    }
    const renderedNetworks: string[] = [];
    const handledIds = new Set<string>();
    for (const network of block.networks) {
      if (!isSupportedId(network.id)) {
        renderedNetworks.push(network.body);
        continue;
      }
      const item = scopedCommunication.get(network.id);
      if (!item || item.cancelled || item.functionNumber !== block.number) continue;
      const ioItem = ioItems.get(item.id);
      if (!ioItem) throw new Error(`${item.id} 未找到 IO-List 数据`);
      renderedNetworks.push(updateNetwork(network.body, item, ioItem, selections));
      handledIds.add(item.id);
    }
    for (const item of desired) {
      if (handledIds.has(item.id)) continue;
      const ioItem = ioItems.get(item.id);
      if (!ioItem) throw new Error(`${item.id} 未找到 IO-List 数据`);
      renderedNetworks.push(updateNetwork(originalTemplates.get(item.id) || templateNetwork.body, item, ioItem, selections));
    }
    const moved = block.networks.some((network) => {
      const item = scopedCommunication.get(network.id);
      return item && !item.cancelled && item.functionNumber !== block.number;
    });
    if (renderedNetworks.length || !moved) {
      renderedByExisting.set(block.number, renderFunction(block, block.number, renderedNetworks, newline));
    }
  }

  const generatedFunctions: number[] = [];
  const missingFunctions = [...desiredByFunction.keys()].filter((number) => !existingByNumber.has(number)).sort((a, b) => a - b);
  const appendedFunctions = missingFunctions.map((number) => {
    generatedFunctions.push(number);
    const networks = (desiredByFunction.get(number) || []).map((item) => {
      const ioItem = ioItems.get(item.id);
      if (!ioItem) throw new Error(`${item.id} 未找到 IO-List 数据`);
      return updateNetwork(originalTemplates.get(item.id) || templateNetwork.body, item, ioItem, selections);
    });
    return renderFunction(templateFunction, number, networks, newline);
  });

  const output: string[] = [];
  let cursor = 0;
  for (const block of functions) {
    output.push(...lines.slice(cursor, block.start));
    const rendered = renderedByExisting.get(block.number);
    if (rendered) output.push(...rendered.split(newline));
    cursor = block.end + 1;
  }
  if (appendedFunctions.length) {
    if (output.length && output[output.length - 1] !== '') output.push('');
    appendedFunctions.forEach((rendered, index) => {
      if (index > 0) output.push('');
      output.push(...rendered.split(newline));
    });
  }
  output.push(...lines.slice(cursor));
  const renderedText = output.join(newline);
  const renderedFunctions = parseFunctions(renderedText.split(/\r?\n/), newline);
  for (const block of renderedFunctions) {
    for (const network of block.networks) {
      if (!isSupportedId(network.id)) continue;
      const item = scopedCommunication.get(network.id);
      if (!item || item.cancelled) throw new Error(`${network.id} 输出网络缺少有效通讯表配置`);
      if (block.number !== item.functionNumber) {
        throw new Error(`${network.id} 应位于外层 FC${item.functionNumber}，实际输出在 FC${block.number}`);
      }
      const callNumbers = [...network.body.matchAll(/CALL\s+FC\s+(\d+)\s*\(/gi)].map((match) => Number(match[1]));
      const reference = network.body.match(/GE\s*:=\s*DB(\d+)\.([A-Za-z0-9_]+)/i);
      if (callNumbers.length !== 1 || callNumbers[0] !== STEP7_BLOCKS.ge.inner) {
        throw new Error(`${network.id} 输出网络必须且只能调用 FC${STEP7_BLOCKS.ge.inner}`);
      }
      if (!reference || reference[2].toUpperCase() !== item.id || Number(reference[1]) !== item.dbNumber) {
        throw new Error(`${network.id} 输出 GE 结构体引用应为 DB${item.dbNumber}.${item.id}`);
      }
    }
  }
  return {
    text: renderedText,
    updated: updatedCount,
    added: addedCount,
    removed: removedCount,
    generatedFunctions,
  };
}

type IsolationSelections = Partial<Record<string, GEIsolationKind>>;

function IsolationReview({ items, selections, onChange }: {
  items: GEIoItem[];
  selections: IsolationSelections;
  onChange: (next: IsolationSelections) => void;
}) {
  const [query, setQuery] = useState('');
  const [batch, setBatch] = useState<GEIsolationKind | ''>('');
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const keyword = query.trim().toUpperCase();
  const filtered = items.filter(item =>
    [item.id, item.tag, item.equipment, item.location, item.reason].some(value => value?.toUpperCase().includes(keyword)),
  );
  const pending = filtered.filter(item => !selections[item.id]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const options = ISOLATION_OPTIONS.map(option =>
    <option key={option.value} value={option.value}>{option.label}（{option.address}）</option>,
  );
  const selectClass = 'rounded border border-gray-600 bg-gray-800 px-2 py-1.5 text-xs text-white focus:border-orange-500';
  const applyBatch = () => {
    if (!batch) return;
    const next = { ...selections };
    for (const item of pending) next[item.id] = batch;
    onChange(next);
    setBatch('');
  };

  return (
    <section className="bg-amber-900/20 border border-amber-500/40 rounded-lg p-4 space-y-3">
      <h4 className="text-sm font-medium text-amber-300">
        手动指定隔离类型 · 共 {items.length} 项，待选 {items.filter(item => !selections[item.id]).length} 项
      </h4>
      <p className="text-xs text-gray-300">可逐条选择，或筛选后跨页填写所有待选项。已选项保留，可单独修改。选完后再次点击“生成 GE 网络”。</p>
      <div className="flex flex-wrap gap-2 items-center text-xs text-gray-300">
        <input aria-label="筛选隔离点位" placeholder="按编号、标签、设备类型或原因筛选" value={query}
          onChange={event => { setQuery(event.target.value); setPage(0); }}
          className={selectClass + ' min-w-60 flex-1'} />
        <span>匹配 {filtered.length} 项</span>
        <select aria-label="批量隔离类型" className={selectClass} value={batch}
          onChange={event => setBatch(event.target.value as GEIsolationKind | '')}>
          <option value="">选择批量隔离类型</option>{options}
        </select>
        <button type="button" disabled={!batch || !pending.length} onClick={applyBatch}
          className="rounded bg-orange-500 text-white px-3 py-1.5 disabled:opacity-40">应用到筛选内 {pending.length} 个待选项</button>
      </div>
      <div key={page + ':' + query} className="space-y-2 max-h-80 overflow-auto">
        {!filtered.length && <p className="text-gray-400 text-xs">无匹配项，请修改筛选条件。</p>}
        {filtered.slice(page * pageSize, (page + 1) * pageSize).map(item => (
          <div key={item.id} className="grid grid-cols-1 md:grid-cols-[80px_minmax(0,1fr)_210px] gap-2 items-center bg-gray-900/50 border border-gray-700 rounded p-2 text-xs">
            <span className="font-mono text-orange-300">{item.id}</span>
            <div className="break-all text-gray-200">{item.tag}
              <div className="text-gray-400 mt-1">{item.location} · Equipment：{item.equipment || '空'} · <span className="text-amber-300">{item.reason}</span></div>
            </div>
            <select aria-label={item.id + ' 隔离类型'} value={selections[item.id] || ''} className={selectClass}
              onChange={event => onChange({ ...selections, [item.id]: (event.target.value || undefined) as GEIsolationKind | undefined })}>
              <option value="">请选择隔离类型</option>{options}
            </select>
          </div>
        ))}
      </div>
      {pages > 1 && <div className="flex items-center justify-end gap-3 text-gray-300 text-xs">
        <button type="button" disabled={!page} className="disabled:opacity-40" onClick={() => setPage(page - 1)}>上一页</button>
        第 {page + 1} / {pages} 页
        <button type="button" disabled={page + 1 >= pages} className="disabled:opacity-40" onClick={() => setPage(page + 1)}>下一页</button>
      </div>}
    </section>
  );
}

export const GESyncTool: React.FC = () => {
  const sourceRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLInputElement>(null);
  const ioRef = useRef<HTMLInputElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [busy, setBusy] = useState(false);
  const [unknownItems, setUnknownItems] = useState<GEIoItem[]>([]);
  const [unknownSelections, setUnknownSelections] = useState<IsolationSelections>({});
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [ioSelection, setIoSelection] = useState<Step7IOListSelection>({ options: [], selectedIndex: 0 });

  const invalidateResult = () => {
    setResult('');
    setError('');
    setLogs([]);
    setCopied(false);
  };

  const resetInputs = () => {
    invalidateResult();
    setUnknownItems([]);
    setUnknownSelections({});
  };

  const readSource = async () => {
    if (mode === 'paste') {
      const text = pasteRef.current?.value || '';
      if (!text) throw new Error('请先粘贴 STL 源码');
      return text;
    }
    const file = sourceRef.current?.files?.[0];
    if (!file) throw new Error('请选择 STL 源码文件');
    return file.text();
  };

  const process = async () => {
    if (busy || ioSelection.loading) return;
    setBusy(true);
    invalidateResult();
    try {
      await waitForBusyGuardPaint();
      const tableFile = tableRef.current?.files?.[0];
      const ioFile = ioRef.current?.files?.[0];
      if (!tableFile || !ioFile) throw new Error('请选择 STEP7 通讯点表和 IO-List Excel');
      const source = await readSource();
      const sourceCategories = getGESourceCategories(source);
      const communicationWorkbook = XLSX.read(await tableFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(communicationWorkbook);
      const communicationResult = readGECommunicationWorkbook(communicationWorkbook, sourceCategories);
      const communication = communicationResult.items;
      const ioWorkbook = XLSX.read(await ioFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(ioWorkbook);
      const effectiveSelection = ioSelection.options.length ? ioSelection : { options: getStep7IOPLCOptions(ioWorkbook), selectedIndex: 0 };
      if (effectiveSelection.error) throw new Error(effectiveSelection.error);
      const ioItems = readGEIoWorkbook(ioWorkbook, communication, getStep7IOAllowedSheets(ioWorkbook, effectiveSelection));
      const manual = [...ioItems.values()].filter(item => !item.isolation);
      setUnknownItems(manual);
      const missing = manual.filter(item => !unknownSelections[item.id]);
      if (missing.length) {
        setLogs([`已匹配通讯表 Sheet：${communicationResult.matchedSheets.join('、')}`, `隔离类型已自动识别 ${ioItems.size - manual.length} 项，需手动指定 ${manual.length} 项`]);
        throw new Error(`还有 ${missing.length} 个点位未选择隔离类型，请完成选择后再次生成。`);
      }
      const processed = processGESource(source, communication, ioItems, unknownSelections);
      const activeCount = [...communication.values()].filter((item) => !item.cancelled).length;
      setResult(processed.text);
      setLogs([
        `已匹配通讯表 Sheet：${communicationResult.matchedSheets.join('、')}`,
        `读取结构体 ${communication.size} 个（有效 ${activeCount}，删除/取消 ${communication.size - activeCount}）`,
        `IO-List 匹配 ${ioItems.size} 个 Q 点（O 列优先，必要时唯一 R 列回退）`,
        `隔离类型自动识别 ${ioItems.size - manual.length} 项，手动指定 ${manual.length} 项。特殊项目请复核隔离地址。`,
        `更新网络 ${processed.updated} 个，扩展 ${processed.added} 个，删除 ${processed.removed} 个`,
        processed.generatedFunctions.length ? `新增外层 FC：${processed.generatedFunctions.map((number) => `FC${number}`).join('、')}` : '未新增外层 FC',
      ]);
    } catch (caught) {
      setResult('');
      setError(caught instanceof Error ? caught.message : 'GE 处理失败');
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    [sourceRef, tableRef, ioRef].forEach((ref) => {
      if (ref.current) ref.current.value = '';
    });
    if (pasteRef.current) pasteRef.current.value = '';
    resetInputs();
    setIoSelection({ options: [], selectedIndex: 0 });
  };

  const copy = async () => {
    await navigator.clipboard.writeText(result);
    setCopied(true);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([result], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'GE_FC.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <BusyInteractionGuard active={busy} />
      <div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300">
        <Info size={18} className="text-orange-400 flex-shrink-0" />
        <p>只处理 STL/TXT 中已有的设备类别。GE 每 300 个结构体分配一个外层 FC，从 FC221 起至 FC250。风机、门禁、广播分别使用 FC211、FC212、FC213，设备网络内部调用 FC210。FC220 为 GE 总控。</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-sm text-gray-300"><FileText size={16} className="text-orange-400" />STL 源码</label>
          <div className="inline-flex bg-gray-800 border border-gray-600 rounded p-0.5">
            <button onClick={() => { if (mode !== 'file') resetInputs(); setMode('file'); }} className={`px-3 py-1 text-xs rounded ${mode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>文件</button>
            <button onClick={() => { if (mode !== 'paste') resetInputs(); setMode('paste'); }} className={`px-3 py-1 text-xs rounded ${mode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>粘贴</button>
          </div>
          <input ref={sourceRef} onChange={resetInputs} type="file" accept=".txt,.stl" className={`${mode === 'file' ? 'block' : 'hidden'} w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white`} />
          <textarea ref={pasteRef} onChange={resetInputs} className={`${mode === 'paste' ? 'block' : 'hidden'} w-full h-56 bg-gray-900 border border-gray-600 rounded p-3 text-xs text-gray-200 font-mono`} />
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />STEP7 通讯点表</label>
          <input ref={tableRef} onChange={resetInputs} type="file" accept=".xlsx,.xls" className="block w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white" />
          <p className="text-xs text-gray-500">B=IO-LIST-Tagname，C=PLC-Tagname，D=结构体 DB；空值或删除线网络会移除。</p>
        </div>
        <div className="space-y-2">
          <Step7IOListPicker inputRef={ioRef} selection={ioSelection} onSelectionChange={value => { resetInputs(); setIoSelection(value); }} />
          <p className="text-xs text-gray-500">通讯表 B 列优先匹配 IO-List O 列；O 列无匹配时回退到唯一 R 列设备名称，隔离类型优先看 Q 列 Equipment，空白时 GE 按标签识别。非预设、冲突或无法识别时需手动指定。</p>
        </div>
      </div>

      {unknownItems.length > 0 && (
        <IsolationReview items={unknownItems} selections={unknownSelections}
          onChange={next => { invalidateResult(); setUnknownSelections(next); }} />
      )}

      <div className="flex flex-wrap gap-3">
        <button onClick={clear} className="flex items-center gap-2 px-3 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white"><Trash2 size={16} />清除</button>
        <button disabled={busy || ioSelection.loading} onClick={() => void process()} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Play size={16} />生成 GE 网络</button>
        {result && (
          <>
            <button onClick={() => void copy()} className="flex items-center gap-2 px-4 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button>
            <button onClick={download} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Download size={16} />下载 TXT</button>
          </>
        )}
      </div>

      {error && <div className="flex gap-2 p-3 bg-red-900/30 border border-red-500/40 rounded text-red-300 text-sm whitespace-pre-wrap"><AlertCircle size={16} className="flex-shrink-0" />{error}</div>}
      {logs.length > 0 && <div className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 space-y-1">{logs.map((log, index) => <div key={index}>{log}</div>)}</div>}
      {result && <pre className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 font-mono max-h-96 overflow-auto whitespace-pre-wrap">{result.slice(0, 3000)}{result.length > 3000 ? '\n...' : ''}</pre>}
    </div>
  );
};
