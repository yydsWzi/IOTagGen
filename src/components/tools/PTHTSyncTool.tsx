import React, { useRef, useState } from 'react';
import { STEP7_BLOCKS, renumberStep7Call, renumberStep7Function, mappedStep7DbNumber, inStep7Range } from './Step7BlockNumbers';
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
import { Step7IOListPicker, type Step7IOListSelection, getStep7IOAllowedSheets, getStep7IOPLCOptions } from './Step7IOListContext';

export type PTHTKind = 'pt' | 'ht';

export interface PTHTCommunicationItem {
  id: string;
  tag: string;
  dbNumber: number;
  baseByte: number;
  cancelled: boolean;
  sheetName: string;
}

interface PTHTCommunicationResult {
  kind: PTHTKind;
  items: Map<string, PTHTCommunicationItem>;
  sheetsByDb: Map<number, string>;
  matchedSheets: string[];
}

interface PTHTIoItem {
  id: string;
  piwAddress: string;
  description: string;
}

interface NetworkBlock {
  start: number;
  end: number;
  id: string;
  dbNumber: number | null;
  callNumber?: number;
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

interface SourceAnalysis {
  kind: PTHTKind;
  functions: FunctionBlock[];
  targetFunctions: FunctionBlock[];
  dbNumbers: number[];
}

interface PTHTProcessResult {
  text: string;
  kind: PTHTKind;
  updated: number;
  added: number;
  removed: number;
  functionNumbers: number[];
  skippedSheets: string[];
}

const STRUCTURE_PATTERN = /^(?:PT|HT|TT)\d+$/i;
const MAX_NETWORKS_PER_FC = 200;

function kindFromName(name: string): PTHTKind | null {
  const normalized = name.trim().toUpperCase();
  if (normalized.startsWith('PT')) return 'pt';
  if (normalized.startsWith('HT') || normalized.startsWith('TT')) return 'ht';
  return null;
}

function sheetAlias(name: string): 'PT' | 'HT' | 'TT' | null {
  const normalized = name.trim().toUpperCase();
  if (normalized.startsWith('PT')) return 'PT';
  if (normalized.startsWith('HT')) return 'HT';
  if (normalized.startsWith('TT')) return 'TT';
  return null;
}

export function readPTHTCommunicationWorkbook(
  workbook: XLSX.WorkBook,
  kind: PTHTKind,
): PTHTCommunicationResult {
  const matched = workbook.SheetNames
    .map((name) => ({ name, alias: sheetAlias(name) }))
    .filter((entry) => entry.alias && (kind === 'pt' ? entry.alias === 'PT' : entry.alias === 'HT' || entry.alias === 'TT'));
  if (!matched.length) throw new Error(`通讯点表中未找到 ${kind === 'pt' ? 'PT' : 'HT/TT'} 工作表`);
  if (kind === 'ht') {
    const aliases = new Set(matched.map((entry) => entry.alias));
    if (aliases.has('HT') && aliases.has('TT')) {
      throw new Error('通讯点表同时存在 HT 和 TT 工作表，别名配置冲突，已中止生成');
    }
  }

  const items = new Map<string, PTHTCommunicationItem>();
  const sheetsByDb = new Map<number, string>();
  for (const { name: sheetName } of matched) {
    const sheet = workbook.Sheets[sheetName];
    if (getExcelCellString(sheet?.B2) !== 'IO-LIST-Tagname' || getExcelCellString(sheet?.C2) !== 'PLC-Tagname') {
      throw new Error(`${sheetName} 表头错误：B2 必须为 IO-LIST-Tagname，C2 必须为 PLC-Tagname`);
    }
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    let sheetDb: number | null = null;
    const sheetItems: PTHTCommunicationItem[] = [];
    for (let row = 2; row <= range.e.r; row++) {
      const cell = (column: number) => sheet[XLSX.utils.encode_cell({ r: row, c: column })];
      const rawId = getExcelCellString(cell(2));
      const tagCell = cell(1);
      const tag = getExcelCellString(tagCell);
      const cancelled = !tag || hasExcelCellStrikethrough(tagCell);
      if (!rawId || /^SPARE(?:_|$)/i.test(rawId)) {
        if (!rawId && !cancelled) throw new Error(`${sheetName}!C${row + 1} 缺少 PLC-Tagname（PT/HT/TT 编号）`);
        continue;
      }
      if (!STRUCTURE_PATTERN.test(rawId) || kindFromName(rawId) !== kind) {
        if (cancelled) continue;
        throw new Error(`${sheetName} 第 ${row + 1} 行 PLC-Tagname 与 ${kind === 'pt' ? 'PT' : 'HT/TT'} 类型不符：${rawId}`);
      }
      const id = rawId.toUpperCase();
      if (items.has(id)) throw new Error(`通讯点表 PLC-Tagname 重复：${id}`);
      let dbNumber = 0;
      let baseByte = 0;
      if (!cancelled) {
        const dbText = getExcelCellString(cell(3));
        const dbMatch = dbText.match(/^DB\s*(\d+)\s*-\s*(\d+)$/i);
        if (!dbMatch) {
          throw new Error(`${sheetName}!D${row + 1} 必须为 DB号-结构体起始字节，例如 DB30-54，实际为 ${dbText || '空'}`);
        }
        dbNumber = mappedStep7DbNumber('PT', Number(dbMatch[1]));
        baseByte = Number(dbMatch[2]);
        if (sheetDb !== null && sheetDb !== dbNumber) {
          throw new Error(`${sheetName} 同时包含 DB${sheetDb} 和 DB${dbNumber}，每个通讯 Sheet 只能对应一个 DB`);
        }
        sheetDb = dbNumber;
      }
      const item = {
        id,
        tag,
        dbNumber,
        baseByte,
        cancelled,
        sheetName,
      };
      items.set(id, item);
      sheetItems.push(item);
    }
    if (sheetItems.length === 0) throw new Error(`${sheetName} 中未找到有效的 ${kind === 'pt' ? 'PT' : 'HT/TT'} 结构体编号`);
    if (sheetDb === null) continue;
    const previousSheet = sheetsByDb.get(sheetDb);
    if (previousSheet) throw new Error(`通讯点表 ${previousSheet} 和 ${sheetName} 同时对应 DB${sheetDb}`);
    sheetsByDb.set(sheetDb, sheetName);
  }

  const activeTags = new Map<string, string>();
  for (const item of items.values()) {
    if (item.cancelled) continue;
    const existing = activeTags.get(item.tag);
    if (existing) throw new Error(`通讯点表 IO-LIST-Tagname 重复：${item.tag}（${existing}、${item.id}）`);
    activeTags.set(item.tag, item.id);
  }
  return { kind, items, sheetsByDb, matchedSheets: matched.map((entry) => entry.name) };
}

function formatPiwAddress(value: string): string {
  const match = value.trim().match(/^PIW\s*(\d+)$/i);
  if (!match || Number(match[1]) > 8192) {
    throw new Error(`IO 地址格式错误：${value || '空'}，必须为 PIW0 至 PIW8192`);
  }
  return `PIW   ${Number(match[1])}`;
}

function fullDescription(value: string): string {
  const description = value.trim().replace(/\r?\n/g, ' ');
  if (!description) throw new Error('IO Description 不能为空');
  return description;
}

export function readPTHTIoWorkbook(
  workbook: XLSX.WorkBook,
  communication: Map<string, PTHTCommunicationItem>,
  sourceDbNumbers: Set<number>,
  allowedSheets?: Set<string>,
): Map<string, PTHTIoItem> {
  const templateErrors = validateIOWorkbookTemplate(workbook);
  if (templateErrors.length) throw new Error(`IO-List 格式与预定义格式不一致：\n${templateErrors.join('\n')}`);

  const expectedTags = new Map<string, string>();
  for (const item of communication.values()) {
    if (!item.cancelled && sourceDbNumbers.has(item.dbNumber)) expectedTags.set(item.tag, item.id);
  }
  const result = new Map<string, PTHTIoItem>();
  const matchedTags = new Set<string>();
  for (const sheetName of workbook.SheetNames) {
    if (IO_WORKBOOK_TEMPLATE.fixedSheets.includes(sheetName as typeof IO_WORKBOOK_TEMPLATE.fixedSheets[number])) continue;
    if (allowedSheets && !allowedSheets.has(sheetName)) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    for (let row = range.s.r; row <= range.e.r; row++) {
      if (isIODetailHeaderRow(sheet, row)) continue;
      const cell = (column: number) => sheet[XLSX.utils.encode_cell({ r: row, c: column })];
      const equipmentId = getExcelCellString(cell(IO_DETAIL_COLUMNS.equipmentId.index));
      const id = expectedTags.get(equipmentId);
      if (!id) continue;
      const cancelled = Array.from(
        { length: IO_DETAIL_COLUMNS.equipmentId.index - IO_DETAIL_COLUMNS.tagName.index + 1 },
        (_, offset) => cell(IO_DETAIL_COLUMNS.tagName.index + offset),
      ).some(hasExcelCellStrikethrough);
      if (cancelled) throw new Error(`IO-List 点位 ${equipmentId} 的 O:R 存在删除线，已中止生成`);
      if (matchedTags.has(equipmentId)) throw new Error(`IO-List R 列 Equipment ID 重复：${equipmentId}`);
      try {
        result.set(id, {
          id,
          piwAddress: formatPiwAddress(getExcelCellString(cell(IO_DETAIL_COLUMNS.ioAddress.index))),
          description: fullDescription(getExcelCellString(cell(IO_DETAIL_COLUMNS.description.index))),
        });
      } catch (caught) {
        const reason = caught instanceof Error ? caught.message : '点位格式错误';
        throw new Error(`${sheetName} 第 ${row + 1} 行 ${equipmentId}：${reason}`);
      }
      matchedTags.add(equipmentId);
    }
  }

  const missing = [...communication.values()]
    .filter((item) => !item.cancelled && sourceDbNumbers.has(item.dbNumber) && !result.has(item.id))
    .map((item) => `${item.id}：${item.tag}`);
  if (missing.length) {
    throw new Error(`IO-List R 列缺少以下 PT/HT 通讯点，已中止生成：\n${missing.slice(0, 20).join('\n')}${missing.length > 20 ? `\n...其余 ${missing.length - 20} 项` : ''}`);
  }
  return result;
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
      const structure = body.match(/PT\s*:=\s*DB\s*(\d+)\.((?:PT|HT|TT)\d+)/i);
      if (/\bPT\s*:=/i.test(body) && !structure) {
        throw new Error(`FC${match[1]} 中 PT 参数必须引用 DB号.PT/HT/TT编号`);
      }
      const id = structure?.[2]?.toUpperCase() || '';
      if (id && !STRUCTURE_PATTERN.test(id)) throw new Error(`FC${match[1]} 中 PT 结构体编号格式错误：${id}`);
      let callNumber: number | undefined;
      if (id) {
        const calls = [...body.matchAll(/CALL\s+FC\s+(\d+)\s*\(/gi)];
        const acceptedCalls: readonly number[] = [STEP7_BLOCKS.pt.inner, STEP7_BLOCKS.pt.legacyInner];
        if (calls.length !== 1 || !acceptedCalls.includes(Number(calls[0]?.[1]))) {
          throw new Error(`${id} 网络必须且只能调用 FC${STEP7_BLOCKS.pt.inner}（兼容旧 FC${STEP7_BLOCKS.pt.legacyInner}）`);
        }
        callNumber = Number(calls[0][1]);
      }
      networks.push({
        start: networkStart,
        end: networkEnd,
        id,
        dbNumber: structure ? mappedStep7DbNumber('PT', Number(structure[1])) : null,
        callNumber,
        body,
      });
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
  const duplicateNumbers = functions.map((block) => block.number).filter((number, index, all) => all.indexOf(number) !== index);
  if (duplicateNumbers.length) throw new Error(`STL 源文件外层 FC 编号重复：${[...new Set(duplicateNumbers)].join('、')}`);
  return functions;
}

export function analyzePTHTSource(source: string): SourceAnalysis {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const functions = parseFunctions(source.split(/\r?\n/), newline);
  const targetFunctions = functions.filter((block) => block.networks.some((network) => Boolean(network.id)));
  if (!targetFunctions.length) throw new Error('STL 源文件中未找到 PT := DBx.PTxxx/HTxxx/TTxxx 网络模板');
  const kinds = new Set<PTHTKind>();
  const dbOwners = new Map<number, number>();
  if (targetFunctions.some((block) => block.number === STEP7_BLOCKS.pt.legacyOuter)
      && functions.some((block) => block.number === STEP7_BLOCKS.pt.first)) {
    throw new Error('旧 PT/HT FC160 迁移目标 FC171 已在源码中占用');
  }
  for (const block of targetFunctions) {
    if (block.number !== STEP7_BLOCKS.pt.legacyOuter && (block.number < STEP7_BLOCKS.pt.first || block.number > STEP7_BLOCKS.pt.last)) {
      throw new Error(`目标外层 FC${block.number} 无效：PT/HT 外层 FC 使用 FC171–179，兼容旧 FC160`);
    }
    const targetNetworks = block.networks.filter((network) => network.id);
    if (targetNetworks.length > MAX_NETWORKS_PER_FC) {
      throw new Error(`FC${block.number} 已包含 ${targetNetworks.length} 个 PT/HT 网络，超过 200 个容量上限`);
    }
    const dbNumbers = new Set(targetNetworks.map((network) => network.dbNumber!));
    if (dbNumbers.size !== 1) throw new Error(`FC${block.number} 同时引用多个结构体 DB，每个外层 FC 只能对应一个通讯 Sheet/DB`);
    const dbNumber = [...dbNumbers][0];
    if (!inStep7Range(dbNumber, [STEP7_BLOCKS.pt.first, STEP7_BLOCKS.pt.last])) {
      throw new Error(`FC${block.number} 引用 DB${dbNumber}，PT/HT 的结构体应使用 DB171–179`);
    }
    const normalizedOuter = block.number === STEP7_BLOCKS.pt.legacyOuter ? STEP7_BLOCKS.pt.first : block.number;
    if (normalizedOuter !== dbNumber) {
      throw new Error(`FC${block.number} 的 PT/HT 网络引用 DB${dbNumber}，编号映射要求外层 FC${normalizedOuter} 与结构体 DB 同号`);
    }
    const owner = dbOwners.get(dbNumber);
    if (owner !== undefined) throw new Error(`FC${owner} 和 FC${block.number} 同时对应 DB${dbNumber}`);
    dbOwners.set(dbNumber, block.number);
    targetNetworks.forEach((network) => kinds.add(kindFromName(network.id)!));
  }
  if (kinds.size !== 1) throw new Error('一次生成只能处理 PT 或 HT/TT 其中一类，请将源码网络拆分后分别生成');
  return {
    kind: [...kinds][0],
    functions,
    targetFunctions,
    dbNumbers: [...dbOwners.keys()],
  };
}

function replaceParameter(source: string, name: string, value: string): string {
  const pattern = new RegExp(`(^\\s*${name}\\s*:=\\s*)[^,\\r\\n]*(,)`, 'im');
  if (!pattern.test(source)) throw new Error(`网络缺少 ${name} 参数`);
  return source.replace(pattern, `$1${value}$2`);
}

function updateNetwork(source: string, item: PTHTCommunicationItem, ioItem: PTHTIoItem): string {
  const calls = [...source.matchAll(/CALL\s+FC\s+(\d+)\s*\(/gi)];
  const acceptedCalls: readonly number[] = [STEP7_BLOCKS.pt.inner, STEP7_BLOCKS.pt.legacyInner];
  if (calls.length !== 1 || !acceptedCalls.includes(Number(calls[0]?.[1]))) {
    throw new Error(`${item.id} 网络必须且只能调用 FC ${STEP7_BLOCKS.pt.inner}`);
  }
  let updated = renumberStep7Call(source, STEP7_BLOCKS.pt.inner, Number(calls[0][1]));
  if (!/^TITLE\s*=.*$/im.test(updated)) throw new Error(`${item.id} 网络缺少 TITLE`);
  updated = updated.replace(/^TITLE\s*=.*$/im, `TITLE =${item.id}  //${ioItem.description}`);
  updated = replaceParameter(updated, 'SIG_MODE', '0');
  updated = replaceParameter(updated, 'PIW_IN', ioItem.piwAddress);
  updated = replaceParameter(updated, 'AI_IN', '0.000000e+00');
  updated = replaceParameter(updated, 'SPN_HI', `DB${item.dbNumber}.DBD${String(item.baseByte + 32).padStart(5, ' ')}`);
  updated = replaceParameter(updated, 'SPN_LO', `DB${item.dbNumber}.DBD${String(item.baseByte + 36).padStart(5, ' ')}`);
  const structurePattern = /(PT\s*:=\s*)DB\s*\d+\.(?:PT|HT|TT)\d+(\s*\);)/i;
  if (!structurePattern.test(updated)) throw new Error(`${item.id} 网络缺少 PT := DBx.PTxxx/HTxxx/TTxxx 参数`);
  return updated.replace(structurePattern, `$1DB${item.dbNumber}.${item.id}$2`);
}

function renderFunction(block: FunctionBlock, networks: string[], newline: string): string {
  const text = [...block.prefix, ...networks.flatMap((network) => network.split(newline)), ...block.tail].join(newline);
  return block.number === STEP7_BLOCKS.pt.legacyOuter && block.networks.some(network => network.id)
    ? renumberStep7Function(text, STEP7_BLOCKS.pt.first) : text;
}

export function processPTHTSource(
  source: string,
  communication: PTHTCommunicationResult,
  ioItems: Map<string, PTHTIoItem>,
): PTHTProcessResult {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const analysis = analyzePTHTSource(source);
  if (analysis.kind !== communication.kind) throw new Error('STL 源码设备类型与通讯 Sheet 类型不一致');

  const targetByFunction = new Map<number, { dbNumber: number; items: PTHTCommunicationItem[] }>();
  const sourceIds = new Set<string>();
  for (const block of analysis.targetFunctions) {
    const targetNetworks = block.networks.filter((network) => network.id);
    const dbNumber = targetNetworks[0].dbNumber!;
    const items = [...communication.items.values()].filter((item) => item.dbNumber === dbNumber);
    const sheetName = communication.sheetsByDb.get(dbNumber);
    if (!sheetName) {
      const sourceNetworksAreCancelled = targetNetworks.length > 0
        && targetNetworks.every((network) => communication.items.get(network.id)?.cancelled);
      if (sourceNetworksAreCancelled) {
        targetByFunction.set(block.number, { dbNumber, items: [] });
        for (const network of targetNetworks) sourceIds.add(network.id);
        continue;
      }
      throw new Error(`FC${block.number} 引用 DB${dbNumber}，但通讯点表没有对应的 ${analysis.kind === 'pt' ? 'PT' : 'HT/TT'} Sheet`);
    }
    const activeCount = items.filter((item) => !item.cancelled).length;
    if (activeCount > MAX_NETWORKS_PER_FC) {
      throw new Error(`${sheetName} 对应 DB${dbNumber} 有 ${activeCount} 个有效网络，超过单个 FC 200 个容量上限`);
    }
    targetByFunction.set(block.number, { dbNumber, items });
    for (const network of targetNetworks) {
      if (sourceIds.has(network.id)) throw new Error(`STL 源文件 PT/HT 网络重复：${network.id}`);
      sourceIds.add(network.id);
    }
  }

  let updatedCount = 0;
  let addedCount = 0;
  let removedCount = 0;
  const renderedFunctions = new Map<number, string>();
  for (const block of analysis.functions) {
    const target = targetByFunction.get(block.number);
    if (!target) {
      renderedFunctions.set(block.number, renderFunction(block, block.networks.map((network) => network.body), newline));
      continue;
    }
    const itemById = new Map(target.items.map((item) => [item.id, item]));
    const activeItems = target.items.filter((item) => !item.cancelled);
    const activeSet = new Set(activeItems.map((item) => item.id));
    const existingIds = new Set(block.networks.filter((network) => network.id).map((network) => network.id));
    const template = block.networks.find((network) => network.id);
    if (!template) throw new Error(`FC${block.number} 缺少可复制的 PT/HT 网络模板`);
    const renderedNetworks: string[] = [];
    for (const network of block.networks) {
      if (!network.id) {
        renderedNetworks.push(network.body);
        continue;
      }
      const item = itemById.get(network.id);
      if (!item || !activeSet.has(network.id)) {
        removedCount++;
        continue;
      }
      const ioItem = ioItems.get(network.id);
      if (!ioItem) throw new Error(`${network.id} 未找到 IO-List 数据`);
      renderedNetworks.push(updateNetwork(network.body, item, ioItem));
      updatedCount++;
    }
    for (const item of activeItems) {
      if (existingIds.has(item.id)) continue;
      const ioItem = ioItems.get(item.id);
      if (!ioItem) throw new Error(`${item.id} 未找到 IO-List 数据，无法扩展网络`);
      renderedNetworks.push(updateNetwork(template.body, item, ioItem));
      addedCount++;
    }
    renderedFunctions.set(block.number, renderFunction(block, renderedNetworks, newline));
  }

  const output: string[] = [];
  let cursor = 0;
  for (const block of analysis.functions) {
    output.push(...lines.slice(cursor, block.start));
    output.push(...renderedFunctions.get(block.number)!.split(newline));
    cursor = block.end + 1;
  }
  output.push(...lines.slice(cursor));
  const renderedText = output.join(newline);
  const verifiedFunctions = parseFunctions(renderedText.split(/\r?\n/), newline);
  const renderedByNumber = new Map(verifiedFunctions.map((block) => [block.number, block]));
  for (const sourceBlock of analysis.targetFunctions) {
    const expectedOuter = sourceBlock.number === STEP7_BLOCKS.pt.legacyOuter
      ? STEP7_BLOCKS.pt.first : sourceBlock.number;
    if (!renderedByNumber.has(expectedOuter)) {
      throw new Error(`PT/HT 输出缺少外层 FC${expectedOuter}`);
    }
  }
  for (const block of verifiedFunctions) {
    for (const network of block.networks) {
      if (!network.id) continue;
      const item = communication.items.get(network.id);
      if (!item || item.cancelled) throw new Error(`${network.id} 输出网络缺少有效通讯表配置`);
      if (block.number !== item.dbNumber || network.dbNumber !== item.dbNumber) {
        throw new Error(`${network.id} 输出外层 FC、结构体 DB 必须均为 DB/FC${item.dbNumber}`);
      }
      if (network.callNumber !== STEP7_BLOCKS.pt.inner) {
        throw new Error(`${network.id} 输出内部调用必须为 FC${STEP7_BLOCKS.pt.inner}`);
      }
    }
  }
  const sourceDbSet = new Set(analysis.dbNumbers);
  return {
    text: renderedText,
    kind: analysis.kind,
    updated: updatedCount,
    added: addedCount,
    removed: removedCount,
    functionNumbers: analysis.targetFunctions.map((block) => block.number === STEP7_BLOCKS.pt.legacyOuter ? STEP7_BLOCKS.pt.first : block.number),
    skippedSheets: communication.matchedSheets.filter((sheet) => {
      const db = [...communication.sheetsByDb.entries()].find(([, name]) => name === sheet)?.[0];
      return db === undefined || !sourceDbSet.has(db);
    }),
  };
}

export const PTHTSyncTool: React.FC = () => {
  const sourceRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLInputElement>(null);
  const ioRef = useRef<HTMLInputElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [ioSelection, setIoSelection] = useState<Step7IOListSelection>({ options: [], selectedIndex: 0 });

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
    setError('');
    setLogs([]);
    setCopied(false);
    try {
      const tableFile = tableRef.current?.files?.[0];
      const ioFile = ioRef.current?.files?.[0];
      if (!tableFile || !ioFile) throw new Error('请选择 STEP7 通讯点表和 IO-List Excel');
      const source = await readSource();
      const sourceAnalysis = analyzePTHTSource(source);
      const communicationWorkbook = XLSX.read(await tableFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(communicationWorkbook);
      const communication = readPTHTCommunicationWorkbook(communicationWorkbook, sourceAnalysis.kind);
      const sourceDbNumbers = new Set(sourceAnalysis.dbNumbers);
      const ioWorkbook = XLSX.read(await ioFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(ioWorkbook);
      const effectiveSelection = ioSelection.options.length ? ioSelection : { options: getStep7IOPLCOptions(ioWorkbook), selectedIndex: 0 };
      if (effectiveSelection.error) throw new Error(effectiveSelection.error);
      const ioItems = readPTHTIoWorkbook(ioWorkbook, communication.items, sourceDbNumbers, getStep7IOAllowedSheets(ioWorkbook, effectiveSelection));
      const processed = processPTHTSource(source, communication, ioItems);
      const inScopeItems = [...communication.items.values()].filter((item) => sourceDbNumbers.has(item.dbNumber));
      const activeCount = inScopeItems.filter((item) => !item.cancelled).length;
      setResult(processed.text);
      setLogs([
        `源码类型：${processed.kind === 'pt' ? 'PT' : 'HT/TT'}`,
        `处理外层 FC：${processed.functionNumbers.map((number) => `FC${number}`).join('、')}`,
        `对应通讯 Sheet：${[...sourceDbNumbers].map((db) => `${communication.sheetsByDb.get(db)}（DB${db}）`).join('、')}`,
        `读取范围内结构体 ${inScopeItems.length} 个（有效 ${activeCount}，删除/取消 ${inScopeItems.length - activeCount}）`,
        `IO-List R 列精确匹配 ${ioItems.size} 个 PIW 点`,
        `更新网络 ${processed.updated} 个，扩展 ${processed.added} 个，删除 ${processed.removed} 个`,
        ...(processed.skippedSheets.length ? [`源码未包含对应 DB，跳过 Sheet：${processed.skippedSheets.join('、')}`] : []),
      ]);
    } catch (caught) {
      setResult('');
      setError(caught instanceof Error ? caught.message : 'PT/HT 处理失败');
    }
  };

  const clear = () => {
    [sourceRef, tableRef, ioRef].forEach((ref) => {
      if (ref.current) ref.current.value = '';
    });
    if (pasteRef.current) pasteRef.current.value = '';
    setResult('');
    setError('');
    setLogs([]);
    setCopied(false);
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
    anchor.download = 'PT_HT_FC.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300">
        <Info size={18} className="text-orange-400 flex-shrink-0" />
        <p>单次生成只能处理 PT 或 HT/TT 一类。工具根据 STL 中的结构体类型选择对应通讯 Sheet；如项目同时有 PT 与 HT/TT，请分别使用对应的 STL 源码运行两次。HT 和 TT 是别名，一次 HT/TT 生成只能选用其中一种 Sheet。每个外层 FC 对应同号 DB，最多 200 个网络；旧 FC160/DB30 映射到 FC171/DB171，网络内部使用 FC170。</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-sm text-gray-300"><FileText size={16} className="text-orange-400" />STL 源码</label>
          <div className="inline-flex bg-gray-800 border border-gray-600 rounded p-0.5">
            <button onClick={() => setMode('file')} className={`px-3 py-1 text-xs rounded ${mode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>文件</button>
            <button onClick={() => setMode('paste')} className={`px-3 py-1 text-xs rounded ${mode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>粘贴</button>
          </div>
          <input ref={sourceRef} type="file" accept=".txt,.stl" className={`${mode === 'file' ? 'block' : 'hidden'} w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white`} />
          <textarea ref={pasteRef} className={`${mode === 'paste' ? 'block' : 'hidden'} w-full h-56 bg-gray-900 border border-gray-600 rounded p-3 text-xs text-gray-200 font-mono`} />
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />STEP7 通讯点表</label>
          <input ref={tableRef} type="file" accept=".xlsx,.xls" className="block w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white" />
        </div>
        <div className="space-y-2">
          <Step7IOListPicker inputRef={ioRef} selection={ioSelection} onSelectionChange={setIoSelection} />
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button onClick={clear} title="清除已导入的源码、表格和结果" className="flex items-center gap-2 px-3 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white"><Trash2 size={16} />清除</button>
        <button onClick={() => void process()} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm font-medium text-white"><Play size={16} />生成 PT/HT 网络</button>
        {result && <>
          <button onClick={() => void copy()} className="flex items-center gap-2 px-4 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button>
          <button onClick={download} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Download size={16} />下载 TXT</button>
        </>}
      </div>
      {error && <div className="flex gap-2 p-3 bg-red-900/30 border border-red-500/40 rounded text-red-300 text-sm whitespace-pre-wrap"><AlertCircle size={16} />{error}</div>}
      {logs.length > 0 && <div className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 space-y-1">{logs.map((log, index) => <div key={index}>{log}</div>)}</div>}
      {result && <pre className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 font-mono max-h-96 overflow-auto whitespace-pre-wrap">{result.slice(0, 2500)}{result.length > 2500 ? '\n...' : ''}</pre>}
    </div>
  );
};
