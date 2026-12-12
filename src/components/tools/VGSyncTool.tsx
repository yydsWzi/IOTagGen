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

export interface VGCommunicationItem {
  id: string;
  tag: string;
  dbNumber: number;
  cancelled: boolean;
  sheetName: string;
}

export interface VGCommunicationResult {
  items: Map<string, VGCommunicationItem>;
  matchedSheets: string[];
}

interface VGIoItem {
  id: string;
  inputAddress: string;
  description: string;
}

interface NetworkBlock {
  start: number;
  end: number;
  id: string;
  body: string;
  callNumber?: number;
  dbNumber?: number;
}

interface FunctionBlock {
  number: number;
  start: number;
  end: number;
  prefix: string[];
  tail: string[];
  networks: NetworkBlock[];
}

interface VGProcessResult {
  text: string;
  updated: number;
  added: number;
  removed: number;
  functionNumbers: number[];
}

const VG_ID_PATTERN = /^(?:VG|PSG)\d+$/i;

function getVGAlias(sheetName: string): 'VG' | 'PSG' | null {
  const normalized = sheetName.trim().toUpperCase();
  if (normalized.startsWith('PSG')) return 'PSG';
  if (normalized.startsWith('VG')) return 'VG';
  return null;
}

export function readVGCommunicationWorkbook(workbook: XLSX.WorkBook): VGCommunicationResult {
  const sheetsByAlias = new Map<'VG' | 'PSG', string[]>();
  for (const sheetName of workbook.SheetNames) {
    const alias = getVGAlias(sheetName);
    if (!alias) continue;
    const values = sheetsByAlias.get(alias) || [];
    values.push(sheetName);
    sheetsByAlias.set(alias, values);
  }
  if (sheetsByAlias.has('VG') && sheetsByAlias.has('PSG')) {
    throw new Error('通讯点表同时存在 VG 和 PSG 工作表，别名配置冲突，已中止生成');
  }
  const matchedSheets = sheetsByAlias.get('VG') || sheetsByAlias.get('PSG') || [];
  if (!matchedSheets.length) throw new Error('通讯点表中未找到 VG 或 PSG 工作表');

  const items = new Map<string, VGCommunicationItem>();
  for (const sheetName of matchedSheets) {
    const sheet = workbook.Sheets[sheetName];
    if (getExcelCellString(sheet?.B2) !== 'IO-LIST-Tagname' || getExcelCellString(sheet?.C2) !== 'PLC-Tagname') {
      throw new Error(`${sheetName} 表头错误：B2 必须为 IO-LIST-Tagname，C2 必须为 PLC-Tagname`);
    }
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    for (let row = 2; row <= range.e.r; row++) {
      const cell = (column: number) => sheet[XLSX.utils.encode_cell({ r: row, c: column })];
      const rawId = getExcelCellString(cell(2));
      const tagCell = cell(1);
      const tag = getExcelCellString(tagCell);
      const cancelled = !tag || hasExcelCellStrikethrough(tagCell);
      if (!rawId || /^SPARE(?:_|$)/i.test(rawId)) {
        if (!rawId && !cancelled) throw new Error(`${sheetName}!C${row + 1} 缺少 PLC-Tagname（VG/PSG 编号）`);
        continue;
      }
      if (!VG_ID_PATTERN.test(rawId)) {
        if (cancelled) continue;
        throw new Error(`${sheetName}!C${row + 1} 的 PLC-Tagname 必须为 VG 或 PSG 加数字编号，实际为 ${rawId}`);
      }
      const id = rawId.toUpperCase();
      if (items.has(id)) throw new Error(`通讯点表 PLC-Tagname 重复：${id}`);
      let dbNumber = 0;
      if (!cancelled) {
        const dbText = getExcelCellString(cell(3));
        const dbMatch = dbText.match(/^DB\s*(\d+)(?:\s*-\s*\d+)?$/i);
        if (!dbMatch) {
          throw new Error(`${sheetName}!D${row + 1} 必须为 DB 编号或 DB号-偏移，实际为 ${dbText || '空'}`);
        }
        dbNumber = mappedStep7DbNumber('VG', Number(dbMatch[1]));
        if (!inStep7Range(dbNumber, [STEP7_BLOCKS.vg.first, STEP7_BLOCKS.vg.last])) {
          throw new Error(`${sheetName}!D${row + 1}（${id}）使用 DB${dbNumber}，应使用 DB181–DB189；旧 DB17 会迁移至 DB181`);
        }
      }
      items.set(id, {
        id,
        tag,
        dbNumber,
        cancelled,
        sheetName,
      });
    }
  }
  if (!items.size) throw new Error(`${matchedSheets.join('、')} 中未找到 VG/PSG 结构体编号`);

  const activeTags = new Map<string, string>();
  for (const item of items.values()) {
    if (item.cancelled) continue;
    const existing = activeTags.get(item.tag);
    if (existing) throw new Error(`通讯点表 IO-LIST-Tagname 重复：${item.tag}（${existing}、${item.id}）`);
    activeTags.set(item.tag, item.id);
  }
  return { items, matchedSheets };
}

function formatIAddress(value: string): string {
  const match = value.trim().match(/^I(\d+)\.(\d+)$/i);
  if (!match || Number(match[1]) > 8192 || Number(match[2]) > 7) {
    throw new Error(`IO 地址格式错误：${value || '空'}，必须为 I0.0 至 I8192.7 的位绝对地址`);
  }
  return `DB3.DBX${match[1].padStart(5, ' ')}.${match[2]}`;
}

function getVGDescription(value: string): string {
  const normalized = value.trim().replace(/\r?\n/g, ' ');
  if (!normalized.endsWith('_报警')) {
    throw new Error(`IO Description 必须以“_报警”结尾，实际为 ${normalized || '空'}`);
  }
  const description = normalized.slice(0, -'_报警'.length).trim();
  if (!description) throw new Error('IO Description 删除“_报警”后不能为空');
  return description;
}

export function readVGIoWorkbook(
  workbook: XLSX.WorkBook,
  communication: Map<string, VGCommunicationItem>,
  allowedSheets?: Set<string>,
): Map<string, VGIoItem> {
  const templateErrors = validateIOWorkbookTemplate(workbook);
  if (templateErrors.length) throw new Error(`IO-List 格式与预定义格式不一致：\n${templateErrors.join('\n')}`);

  const expectedTags = new Map<string, string>();
  for (const item of communication.values()) {
    if (!item.cancelled) expectedTags.set(item.tag, item.id);
  }
  const result = new Map<string, VGIoItem>();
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
          inputAddress: formatIAddress(getExcelCellString(cell(IO_DETAIL_COLUMNS.ioAddress.index))),
          description: getVGDescription(getExcelCellString(cell(IO_DETAIL_COLUMNS.description.index))),
        });
      } catch (caught) {
        const reason = caught instanceof Error ? caught.message : '点位格式错误';
        throw new Error(`${sheetName} 第 ${row + 1} 行 ${equipmentId}：${reason}`);
      }
      matchedTags.add(equipmentId);
    }
  }

  const missing = [...communication.values()]
    .filter((item) => !item.cancelled && !result.has(item.id))
    .map((item) => `${item.id}：${item.tag}`);
  if (missing.length) {
    throw new Error(`IO-List R 列缺少以下 VG/PSG 通讯点，已中止生成：\n${missing.slice(0, 20).join('\n')}${missing.length > 20 ? `\n...其余 ${missing.length - 20} 项` : ''}`);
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
      const hasVgParameter = /\bVG\s*:=/i.test(body);
      const reference = body.match(/\bVG\s*:=\s*DB(\d+)\.([A-Za-z0-9_]+)/i);
      if (hasVgParameter && !reference) throw new Error(`FC${match[1]} 中的 VG 参数必须引用 DB号.VG/PSG编号`);
      const id = reference?.[2]?.toUpperCase() || '';
      if (id && !VG_ID_PATTERN.test(id)) throw new Error(`FC${match[1]} 中 VG 结构体编号格式错误：${id}`);
      let callNumber: number | undefined;
      if (id) {
        const calls = [...body.matchAll(/CALL\s+FC\s+(\d+)\s*\(/gi)];
        const acceptedCalls: readonly number[] = [STEP7_BLOCKS.vg.inner, STEP7_BLOCKS.vg.legacyInner, STEP7_BLOCKS.vg.previousInner];
        if (calls.length !== 1 || !acceptedCalls.includes(Number(calls[0]?.[1]))) {
          throw new Error(`${id} 网络必须且只能调用 FC${STEP7_BLOCKS.vg.inner}（兼容旧 FC${STEP7_BLOCKS.vg.legacyInner}/FC${STEP7_BLOCKS.vg.previousInner}）`);
        }
        callNumber = Number(calls[0][1]);
      }
      networks.push({ start: networkStart, end: networkEnd, id, body, callNumber, dbNumber: reference ? Number(reference[1]) : undefined });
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

function replaceAlarmInput(block: string, id: string, address: string): string {
  const pattern = /(^\s*A\s+)DB\d+\.DBX\s+\d+\.\d+[^;\r\n]*;[^\r\n]*(\r?\n\s*=\s*L\s+0\.0\s*;)/im;
  if (!pattern.test(block)) throw new Error(`${id} 网络缺少写入 L 0.0 的 DBx.DBX 位绝对地址输入`);
  return block.replace(pattern, `$1${address};$2`);
}

function updateNetwork(source: string, item: VGCommunicationItem, ioItem: VGIoItem): string {
  const call = source.match(/CALL\s+FC\s+(\d+)\s*\(/i);
  if (!call || ![STEP7_BLOCKS.vg.inner, STEP7_BLOCKS.vg.legacyInner, STEP7_BLOCKS.vg.previousInner].some(number => number === Number(call[1]))) throw new Error(`${item.id} 网络内部必须固定 CALL FC 180`);
  let updated = renumberStep7Call(source, STEP7_BLOCKS.vg.inner, Number(call[1]));
  if (!/^TITLE\s*=.*$/im.test(updated)) throw new Error(`${item.id} 网络缺少 TITLE`);
  updated = updated.replace(/^TITLE\s*=.*$/im, `TITLE =${item.id}  //${ioItem.description}`);
  updated = replaceAlarmInput(updated, item.id, ioItem.inputAddress);
  const structurePattern = /(VG\s*:=\s*)DB\d+\.[A-Za-z0-9_]+(\s*\);)/i;
  if (!structurePattern.test(updated)) throw new Error(`${item.id} 网络缺少 VG := DBx.VGxxx/PSGxxx 参数`);
  return updated.replace(structurePattern, `$1DB${item.dbNumber}.${item.id}$2`);
}

function isLegacyVgOuter(number: number): boolean {
  return number === STEP7_BLOCKS.vg.legacyOuter || number === STEP7_BLOCKS.vg.previousOuter;
}

function renderFunction(block: FunctionBlock, networks: string[], newline: string): string {
  const text = [...block.prefix, ...networks.flatMap((network) => network.split(newline)), ...block.tail].join(newline);
  return isLegacyVgOuter(block.number) && block.networks.some(network => network.id)
    ? renumberStep7Function(text, STEP7_BLOCKS.vg.first) : text;
}

export function processVGSource(
  source: string,
  communication: Map<string, VGCommunicationItem>,
  ioItems: Map<string, VGIoItem>,
): VGProcessResult {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const functions = parseFunctions(lines, newline);
  const vgFunctions = functions.filter((block) => block.networks.some((network) => Boolean(network.id)));
  for (const block of vgFunctions) {
    if (!isLegacyVgOuter(block.number) &&
        !inStep7Range(block.number, [STEP7_BLOCKS.vg.first, STEP7_BLOCKS.vg.last])) {
      throw new Error(`VG/PSG 外层 FC${block.number} 无效，应使用 FC181–189`);
    }
  }
  const migrated = vgFunctions.filter((block) => isLegacyVgOuter(block.number));
  if (migrated.length > 1 || (migrated.length === 1 && functions.some((block) => block.number === STEP7_BLOCKS.vg.first))) {
    throw new Error('旧 VG 外层迁移至 FC181 后会与源码中的其他块重号');
  }
  const templateNetwork = vgFunctions.flatMap((block) => block.networks).find((network) => Boolean(network.id));
  if (!templateNetwork || !vgFunctions.length) {
    throw new Error('STL 源文件中未找到包含 VG := DBx.VGxxx/PSGxxx 的网络模板');
  }

  const sourceIds = new Set<string>();
  const originalTemplates = new Map<string, string>();
  for (const block of vgFunctions) {
    for (const network of block.networks) {
      if (!network.id) continue;
      if (sourceIds.has(network.id)) throw new Error(`STL 源文件 VG/PSG 网络重复：${network.id}`);
      sourceIds.add(network.id);
      originalTemplates.set(network.id, network.body);
    }
  }

  const activeItems = [...communication.values()].filter((item) => !item.cancelled);
  const invalidDb = activeItems.find((item) => !inStep7Range(item.dbNumber, [STEP7_BLOCKS.vg.first, STEP7_BLOCKS.vg.last]));
  if (invalidDb) throw new Error(`${invalidDb.sheetName} 的 ${invalidDb.id} 使用 DB${invalidDb.dbNumber}，应使用 DB181–189`);
  const activeSet = new Set(activeItems.map((item) => item.id));
  const missingItems = activeItems.filter((item) => !sourceIds.has(item.id));
  const targetFunction = vgFunctions[vgFunctions.length - 1];
  const renderedFunctions = new Map<number, string>();
  for (const block of functions) {
    const renderedNetworks: string[] = [];
    for (const network of block.networks) {
      if (!network.id) {
        renderedNetworks.push(network.body);
        continue;
      }
      if (!activeSet.has(network.id)) continue;
      const item = communication.get(network.id);
      const ioItem = ioItems.get(network.id);
      if (!item || !ioItem) throw new Error(`${network.id} 未找到通讯表或 IO-List 数据`);
      renderedNetworks.push(updateNetwork(network.body, item, ioItem));
    }
    if (block.number === targetFunction.number) {
      for (const item of missingItems) {
        const ioItem = ioItems.get(item.id);
        if (!ioItem) throw new Error(`${item.id} 未找到 IO-List 数据，无法扩展网络`);
        renderedNetworks.push(updateNetwork(originalTemplates.get(item.id) || templateNetwork.body, item, ioItem));
      }
    }
    renderedFunctions.set(block.number, renderFunction(block, renderedNetworks, newline));
  }

  const output: string[] = [];
  let cursor = 0;
  for (const block of functions) {
    output.push(...lines.slice(cursor, block.start));
    output.push(...renderedFunctions.get(block.number)!.split(newline));
    cursor = block.end + 1;
  }
  output.push(...lines.slice(cursor));
  const renderedText = output.join(newline);
  const verifiedFunctions = parseFunctions(renderedText.split(/\r?\n/), newline);
  for (const block of verifiedFunctions) {
    for (const network of block.networks) {
      if (!network.id) continue;
      const item = communication.get(network.id);
      if (!item || item.cancelled) throw new Error(`${network.id} 输出网络缺少有效通讯表配置`);
      if (!inStep7Range(block.number, [STEP7_BLOCKS.vg.first, STEP7_BLOCKS.vg.last])) {
        throw new Error(`${network.id} 输出外层 FC${block.number} 不在 FC181–FC189 号段内`);
      }
      if (network.callNumber !== STEP7_BLOCKS.vg.inner || network.dbNumber !== item.dbNumber) {
        throw new Error(`${network.id} 输出编号不一致：要求内部 FC${STEP7_BLOCKS.vg.inner}、DB${item.dbNumber} 结构体引用`);
      }
    }
  }
  return {
    text: renderedText,
    updated: activeItems.length - missingItems.length,
    added: missingItems.length,
    removed: [...sourceIds].filter((id) => !communication.has(id) || communication.get(id)?.cancelled).length,
    functionNumbers: vgFunctions.map((block) => isLegacyVgOuter(block.number) ? STEP7_BLOCKS.vg.first : block.number),
  };
}

export const VGSyncTool: React.FC = () => {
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
      const communicationWorkbook = XLSX.read(await tableFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(communicationWorkbook);
      const communicationResult = readVGCommunicationWorkbook(communicationWorkbook);
      const ioWorkbook = XLSX.read(await ioFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(ioWorkbook);
      const effectiveSelection = ioSelection.options.length ? ioSelection : { options: getStep7IOPLCOptions(ioWorkbook), selectedIndex: 0 };
      if (effectiveSelection.error) throw new Error(effectiveSelection.error);
      const ioItems = readVGIoWorkbook(ioWorkbook, communicationResult.items, getStep7IOAllowedSheets(ioWorkbook, effectiveSelection));
      const processed = processVGSource(await readSource(), communicationResult.items, ioItems);
      const activeCount = [...communicationResult.items.values()].filter((item) => !item.cancelled).length;
      setResult(processed.text);
      setLogs([
        `已匹配通讯表 Sheet：${communicationResult.matchedSheets.join('、')}`,
        `读取结构体 ${communicationResult.items.size} 个（有效 ${activeCount}，删除/取消 ${communicationResult.items.size - activeCount}）`,
        `IO-List R 列精确匹配 ${ioItems.size} 个 I 点`,
        `处理外层 FC：${processed.functionNumbers.map((number) => `FC${number}`).join('、')}`,
        `更新网络 ${processed.updated} 个，扩展 ${processed.added} 个，删除 ${processed.removed} 个`,
      ]);
    } catch (caught) {
      setResult('');
      setError(caught instanceof Error ? caught.message : 'VG 处理失败');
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
    anchor.download = 'VG_FC.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300">
        <Info size={18} className="text-orange-400 flex-shrink-0" />
        <p>VG 与 PSG 均表示真空负压表。外层使用 FC181–189，旧 FC170 和上一版 VG FC180 自动迁移为 FC181，内部调用 FC180；通讯点表旧 DB17 自动迁移为 DB181。</p>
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
          <p className="text-xs text-gray-500">VG 或 PSG Sheet：B2=IO-LIST-Tagname，C2=PLC-Tagname，D 列为实际结构体 DB。</p>
        </div>
        <div className="space-y-2">
          <Step7IOListPicker inputRef={ioRef} selection={ioSelection} onSelectionChange={setIoSelection} />
          <p className="text-xs text-gray-500">R 列精确匹配通讯 TagName，J 列必须为 I 位地址，P 列必须以“_报警”结尾。</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button onClick={clear} className="flex items-center gap-2 px-3 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white"><Trash2 size={16} />清除</button>
        <button onClick={() => void process()} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Play size={16} />生成 VG 网络</button>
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
