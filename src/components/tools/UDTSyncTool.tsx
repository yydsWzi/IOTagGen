import React, { useRef, useState } from 'react';
import { assertStep7DbRange, describeStep7DbExtension, mappedStep7DbNumber, planStep7DbExtension, renumberStep7DataBlocks, step7UdtDbRanges } from './Step7BlockNumbers';
import * as XLSX from 'xlsx-js-style';
import { AlertCircle, Check, Copy, Download, FileSpreadsheet, FileText, Info, Play, Trash2 } from 'lucide-react';
import { getExcelCellString, hasExcelCellStrikethrough, restoreImportedStrikethrough } from '../../export/tools/ExcelCellUtils';
import { step7TagColumns } from '../../export/template/WorkbookTemplateContract';
import { ImportFileButton } from './ImportFileButton';
import { isGECommunicationSheetName } from './Step7DeviceSheetUtils';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../BusyInteractionGuard';
import {
  completeExistingDbStructures,
  DbStructureAssignment,
  parseCommunicationDbNumber,
  singleLineDeclarationEnd,
} from './Step7DbStructureCompletion';

interface UdtDbBlock {
  dbNumber: number;
  start: number;
  end: number;
  names: string[];
  deviceType: string;
  numberWidth: number;
}

interface PendingUdtExtension {
  addCount: number;
  startDb: number;
}

interface RawUdtDbBlock {
  dbNumber: number;
  start: number;
  end: number;
  names: string[];
}

const DEVICE_ALIASES: Record<string, string[]> = {
  EQ: ['EQ', 'SEI'], SEI: ['EQ', 'SEI'], FAN: ['FAN', 'EEF'], EEF: ['FAN', 'EEF'],
  VG: ['VG', 'PSG'], PSG: ['VG', 'PSG'],
  ACS: ['ACS', 'MJ'], MJ: ['ACS', 'MJ'],
  PA: ['PA', 'PAS', 'GB'], PAS: ['PA', 'PAS', 'GB'], GB: ['PA', 'PAS', 'GB'],
};

function inferDeviceType(names: string[]): { deviceType: string; width: number } {
  if (names.length === 0) throw new Error('未找到可用于识别设备类型的 UDT 结构体');
  const upperNames = names.map((name) => name.toUpperCase());
  const trailingRuns = upperNames.map((name) => name.match(/\d+$/)?.[0] || '');
  if (trailingRuns.some((digits) => !digits)) {
    throw new Error(`无法从结构体名称识别数字编号：${names.find((_, index) => !trailingRuns[index])}`);
  }

  // STEP7 设备编号至少使用三位。联合检查全部名称可保留 EQ32 这类数字结尾的设备类型。
  const minimumWidth = Math.max(3, String(names.length).length);
  const maximumWidth = Math.min(...trailingRuns.map((digits) => digits.length));
  const candidates: Array<{ deviceType: string; width: number; startsWithZero: boolean }> = [];
  for (let width = minimumWidth; width <= maximumWidth; width++) {
    const prefixes = upperNames.map((name) => name.slice(0, -width));
    if (!prefixes[0] || prefixes.some((prefix) => prefix !== prefixes[0])) continue;
    const numbers = trailingRuns.map((digits) => Number(digits.slice(-width)));
    if (numbers.some((value) => !Number.isSafeInteger(value))) continue;
    if (new Set(numbers).size !== numbers.length) continue;
    candidates.push({ deviceType: prefixes[0], width, startsWithZero: trailingRuns[0].slice(-width).startsWith('0') });
  }
  const mapped = candidates.find((candidate) => step7UdtDbRanges(candidate.deviceType).length > 0);
  if (mapped) return mapped;
  const zeroPadded = candidates.filter((candidate) => candidate.startsWithZero);
  if (zeroPadded.length > 0) {
    const inferred = zeroPadded[zeroPadded.length - 1];
    return { deviceType: inferred.deviceType, width: inferred.width };
  }
  if (candidates.length > 0) {
    const inferred = candidates[0];
    return { deviceType: inferred.deviceType, width: inferred.width };
  }
  throw new Error('无法从 UDT 结构体名称中识别统一的设备类型和不重复的编号');
}

function parseUdtSource(text: string): { blocks: UdtDbBlock[]; deviceType: string; aliases: string[]; structuresPerDb: number } {
  const lines = text.split(/\r?\n/);
  const rawBlocks: RawUdtDbBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const dbMatch = lines[i].match(/^\s*DATA_BLOCK\s+DB\s+(\d+)\s*$/i);
    if (!dbMatch) continue;
    let end = i + 1;
    while (end < lines.length && !/^\s*END_DATA_BLOCK\s*$/.test(lines[end])) end++;
    if (end >= lines.length) throw new Error(`DB ${dbMatch[1]} 缺少 END_DATA_BLOCK`);
    const declarations: string[] = [];
    for (let row = i + 1; row < end; row++) {
      const match = lines[row].match(/^\s*([A-Za-z_][A-Za-z0-9_]*\d+)\s*:\s*UDT\s+\d+\s*;/i);
      if (match) declarations.push(match[1]);
    }
    const spareLines = lines.slice(i + 1, end).filter((line) => /^\s*SPARE\s*:\s*UDT\s+\d+\s*;/i.test(line));
    if (spareLines.length !== 1 || declarations.length === 0) {
      throw new Error(`DB ${dbMatch[1]} 必须以一个 SPARE 开始，并至少包含一个实际 UDT 结构体`);
    }
    rawBlocks.push({ dbNumber: Number(dbMatch[1]), start: i, end, names: declarations });
    i = end;
  }
  if (rawBlocks.length === 0) throw new Error('未识别到非空 UDT DATA_BLOCK');
  const inferred = inferDeviceType(rawBlocks.flatMap((block) => block.names));
  const deviceType = inferred.deviceType;
  const blocks: UdtDbBlock[] = rawBlocks.map((block) => ({
    ...block,
    deviceType,
    numberWidth: inferred.width,
  }));
  const structuresPerDb = Math.max(...blocks.map((block) => block.names.length));
  const aliases = DEVICE_ALIASES[deviceType] || [deviceType];
  return { blocks, deviceType, aliases, structuresPerDb };
}

export function analyzeUdtSource(text: string) {
  const analysis = parseUdtSource(text);
  const ranges = step7UdtDbRanges(analysis.deviceType);
  for (const block of analysis.blocks) {
    assertStep7DbRange(analysis.deviceType, block.dbNumber, ranges, `源码第 ${block.start + 1} 行（${block.names[0]}）`);
  }
  return analysis;
}

function matchesDeviceSheet(sheetName: string, deviceType: string, aliases: string[]): boolean {
  const normalized = sheetName.trim().toUpperCase();
  if (deviceType === 'GE') return isGECommunicationSheetName(normalized);
  if (aliases.includes('FAN') && normalized.includes('风机')) return true;
  if (['ACS', 'MJ'].includes(deviceType) && normalized.includes('门禁')) return true;
  if (['PA', 'PAS', 'GB'].includes(deviceType) && normalized.includes('广播')) return true;
  return aliases.some((alias) => normalized.startsWith(alias));
}

interface UdtCommunicationData {
  comments: Map<string, string>;
  assignments: DbStructureAssignment[];
}

export function parseUdtCommunicationData(
  workbook: XLSX.WorkBook,
  deviceType: string,
  aliases: string[],
): UdtCommunicationData {
  const sheetNames = workbook.SheetNames.filter((name) => matchesDeviceSheet(name, deviceType, aliases));
  if (sheetNames.length === 0) throw new Error(`通讯点表中未找到设备类型 ${deviceType} 对应的工作表`);
  const comments = new Map<string, string>();
  const assignments: DbStructureAssignment[] = [];
  const dbRanges = step7UdtDbRanges(deviceType);
  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const columns = step7TagColumns(sheet, 1);
    if (!columns) {
      throw new Error(`${sheetName} 格式错误：B2 必须为 IO-LIST-Tagname，C2 或 E2 必须有唯一的 PLC-Tagname`);
    }
    const { tagColumn, structureColumn, dbColumn } = columns;
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    for (let row = 2; row <= range.e.r; row++) {
      const cell = (c: number) => sheet[XLSX.utils.encode_cell({ r: row, c })];
      const plcName = getExcelCellString(cell(structureColumn));
      const normalized = plcName.toUpperCase();
      if (!aliases.some((alias) => normalized.startsWith(alias) && /^\d+$/.test(normalized.slice(alias.length)))) continue;
      const isDeleted = Array.from({ length: dbColumn - tagColumn + 1 }, (_, offset) =>
        cell(tagColumn + offset),
      ).some(hasExcelCellStrikethrough);
      const comment = getExcelCellString(cell(tagColumn)).replace(/[\r\n]/g, '');
      if (comments.has(plcName)) throw new Error(`PLC-Tagname 重复：${plcName}`);
      comments.set(plcName, isDeleted ? '' : comment);
      const dbValue = getExcelCellString(cell(dbColumn));
      const location = `${sheetName}!${XLSX.utils.encode_cell({ r: row, c: dbColumn })}（${plcName}）`;
      const dbNumber = mappedStep7DbNumber(deviceType, parseCommunicationDbNumber(dbValue, location));
      assertStep7DbRange(deviceType, dbNumber, dbRanges, location);
      assignments.push({ name: plcName, dbNumber });
    }
  }
  return { comments, assignments };
}

export function parseUdtCommunicationWorkbook(
  workbook: XLSX.WorkBook,
  deviceType: string,
  aliases: string[],
): Map<string, string> {
  return parseUdtCommunicationData(workbook, deviceType, aliases).comments;
}

export function completeUdtStructures(text: string, assignments: DbStructureAssignment[]) {
  const { deviceType } = analyzeUdtSource(text);
  for (const { name, dbNumber } of assignments) {
    assertStep7DbRange(deviceType, dbNumber, step7UdtDbRanges(deviceType), `通讯点表结构体 ${name}`);
  }
  const completed = completeExistingDbStructures(text, assignments, {
    declarationName: (line) => line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*\d+)\s*:\s*UDT\s+\d+\s*;/i)?.[1] || null,
    declarationEnd: singleLineDeclarationEnd,
    chooseTemplate: (_targetName, templates) => templates[0],
  });
  analyzeUdtSource(completed.text);
  return completed;
}

export function writeUdtComments(text: string, comments: Map<string, string>): { text: string; matched: number; missing: string[] } {
  let matched = 0;
  const missing: string[] = [];
  const result = text.replace(
    /^(\s*)([A-Za-z_][A-Za-z0-9_]*\d+)(\s*:\s*UDT\s+\d+\s*;)([^\r\n]*)$/gim,
    (line, indent: string, name: string, declaration: string, tail: string) => {
      if (!comments.has(name)) { missing.push(name); return line; }
      const commentIndex = tail.indexOf('//');
      const spacing = commentIndex >= 0 ? tail.slice(0, commentIndex) : tail;
      matched++;
      return `${indent}${name}${declaration}${spacing}//${comments.get(name) || ''}`;
    },
  );
  return { text: result, matched, missing };
}

function migrateUdtDbSource(source: string): string {
  const { blocks, deviceType } = parseUdtSource(source);
  const migrated = renumberStep7DataBlocks(source, blocks, (block) => mappedStep7DbNumber(deviceType, block.dbNumber));
  analyzeUdtSource(migrated);
  return migrated;
}

function nextUdtDb({ blocks, deviceType }: ReturnType<typeof analyzeUdtSource>, count: number, startDb?: number): number {
  return planStep7DbExtension(deviceType, blocks.map((block) => block.dbNumber), count, step7UdtDbRanges(deviceType), startDb);
}

export function extendUdtDbBlocks(text: string, addCount: number, startDb?: number): string {
  if (!Number.isInteger(addCount) || addCount < 1) throw new Error('新增 DB 块数必须是正整数');
  text = migrateUdtDbSource(text);
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const analysis = analyzeUdtSource(text);
  const template = analysis.blocks.find((block) => block.names.length === analysis.structuresPerDb)
    || analysis.blocks[analysis.blocks.length - 1];
  const templateLines = lines.slice(template.start, template.end + 1);
  const firstDb = nextUdtDb(analysis, addCount, startDb);
  let nextIndex = Math.max(...analysis.blocks.flatMap((block) => block.names.map((name) => Number(name.slice(-block.numberWidth))))) + 1;
  const appended: string[] = [];
  for (let offset = 1; offset <= addCount; offset++) {
    const replacements = new Map<string, string>();
    template.names.forEach((name) => replacements.set(name, `${analysis.deviceType}${String(nextIndex++).padStart(template.numberWidth, '0')}`));
    const clone = templateLines.map((line, index) => {
      let updated = index === 0 ? line.replace(/(DATA_BLOCK\s+DB\s+)\d+/i, (_match, prefix) => prefix + (firstDb + offset - 1)) : line;
      replacements.forEach((replacement, source) => { updated = updated.replace(new RegExp(`\\b${source}\\b`, 'g'), replacement); });
      if (/^\s*[A-Za-z_][A-Za-z0-9_]*\d+\s*:\s*UDT\s+\d+\s*;/.test(updated)) updated = updated.replace(/\/\/.*$/, '//');
      return updated;
    });
    if (appended.length > 0 || lines[lines.length - 1] !== '') appended.push('');
    appended.push(...clone);
  }
  return [...lines, ...appended].join(newline);
}

export const UDTSyncTool: React.FC = () => {
  const sourceRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLInputElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [analysis, setAnalysis] = useState<ReturnType<typeof analyzeUdtSource> | null>(null);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [addCount, setAddCount] = useState(1);
  const [copied, setCopied] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [extensionStartDb, setExtensionStartDb] = useState<number | null>(null);
  const [pendingExtension, setPendingExtension] = useState<PendingUdtExtension | null>(null);
  // workingSource 只保存已完成处理的源码；扩展参数等待“写入注释”统一执行。
  const [workingSource, setWorkingSource] = useState<string | null>(null);

  const rawSource = async () => {
    if (mode === 'paste') { const value = pasteRef.current?.value || ''; if (!value) throw new Error('请先粘贴 STL 源码'); return value; }
    const file = sourceRef.current?.files?.[0]; if (!file) throw new Error('请选择 STL 源码文件'); return file.text();
  };
  const source = async () => workingSource ?? migrateUdtDbSource(await rawSource());
  const resetSourceState = () => {
    setWorkingSource(null);
    setPendingExtension(null);
    setExtensionStartDb(null);
    setAnalysis(null);
    setResult('');
  };
  const analyze = async () => {
    try {
      const migrated = migrateUdtDbSource(await rawSource());
      setAnalysis(analyzeUdtSource(migrated));
      setError('');
    } catch (e: any) { setAnalysis(null); setError(e.message); }
  };
  const process = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    setError(''); setLogs([]); setCopied(false); setResult('');
    try {
      await waitForBusyGuardPaint();
      const table = tableRef.current?.files?.[0]; if (!table) throw new Error('请选择 STEP7 通讯点表');
      const currentSource = await source();
      const current = analyzeUdtSource(currentSource);
      const sourceWithExtension = pendingExtension
        ? extendUdtDbBlocks(currentSource, pendingExtension.addCount, pendingExtension.startDb)
        : currentSource;
      const workbook = XLSX.read(await table.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(workbook);
      const communication = parseUdtCommunicationData(workbook, current.deviceType, current.aliases);
      const completed = completeUdtStructures(sourceWithExtension, communication.assignments);
      const written = writeUdtComments(completed.text, communication.comments);
      setWorkingSource(written.text);
      setResult(written.text);
      setPendingExtension(null);
      setAnalysis(analyzeUdtSource(written.text));
      setLogs([
        `设备类型：${current.deviceType}${current.aliases.length > 1 ? `（${current.aliases.join('/')}）` : ''}`,
        `读取映射 ${communication.comments.size} 条`,
        `补充声明和初值 ${completed.added.length} 个${completed.added.length ? `：${completed.added.join('、')}` : ''}`,
        ...(completed.ignoredDbNumbers.length ? [`源码未包含，跳过 ${completed.ignoredDbNumbers.map((db) => `DB${db}`).join('、')}`] : []),
        `写入/清空注释 ${written.matched} 条`,
        ...(written.missing.length ? [`未匹配 ${written.missing.length} 个：${written.missing.join('、')}`] : []),
      ]);
    } catch (e: any) { setError(e.message); }
    finally { setIsProcessing(false); }
  };
  const requestExtension = async () => {
    setError(''); setExtensionStartDb(null); setPendingExtension(null);
    try {
      const current = analyzeUdtSource(await source());
      setAnalysis(current);
      setExtensionStartDb(nextUdtDb(current, addCount));
    } catch (e: any) { setError(e.message); }
  };
  const extend = async () => {
    setError(''); setCopied(false);
    try {
      if (extensionStartDb === null) return;
      const current = analyzeUdtSource(await source());
      const startDb = nextUdtDb(current, addCount, extensionStartDb);
      setPendingExtension({ addCount, startDb });
      setResult('');
      setLogs((v) => [...v, `已确认扩展 ${addCount} 个 DB，从 DB${startDb} 开始，每 DB ${current.structuresPerDb} 个实际结构体 + 1 个 SPARE。请点击“写入注释”执行。`]);
      setExtensionStartDb(null);
    } catch (e: any) { setError(e.message); }
  };
  const clear = () => { if (sourceRef.current) sourceRef.current.value = ''; if (tableRef.current) tableRef.current.value = ''; if (pasteRef.current) pasteRef.current.value = ''; setAnalysis(null); setWorkingSource(null); setPendingExtension(null); setResult(''); setLogs([]); setError(''); setCopied(false); setExtensionStartDb(null); };
  const copy = async () => { await navigator.clipboard.writeText(result); setCopied(true); };
  const download = () => { const url = URL.createObjectURL(new Blob([result], { type: 'text/plain;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = 'UDT_ALL.txt'; a.click(); URL.revokeObjectURL(url); };

  return <div className="space-y-5">
    <BusyInteractionGuard active={isProcessing} />
    <div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300"><Info size={18} className="text-orange-400 flex-shrink-0" /><div className="space-y-1"><p>仅适用于 UDT 结构体。按通讯表 C/D 或 E/F 列读取 PLC 结构体和实际 DB，使用 B 列写入注释。DB 必须在设备类型号段内。工具会补齐声明和 BEGIN 初值，并清空 B 列至 DB 列之间含删除线的点位注释。</p><p className="text-xs text-gray-400">支持 EMO、EQ/SEI、UVIR、PT/HT/TT、VG/PSG、LAU、FAN/EEF、MJ/ACS、PA/PAS/GB 和 GE。GE 兼容 GC/GR/BSGS/BSGR/VDB/VMB/VDP/VMP Sheet。风机、门禁、广播共享 DB214–219，确认扩展前请核对目标 CPU 的完整块清单。</p></div></div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileText size={16} className="text-orange-400" />STL 源码</label><div className="inline-flex bg-gray-800 border border-gray-600 rounded p-0.5"><button onClick={() => { setMode('file'); resetSourceState(); }} className={`px-3 py-1 text-xs rounded ${mode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>文件</button><button onClick={() => { setMode('paste'); resetSourceState(); }} className={`px-3 py-1 text-xs rounded ${mode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>粘贴</button></div>{mode === 'file' && <ImportFileButton inputRef={sourceRef} accept=".txt" buttonText="导入 STL 源码" onChange={() => { resetSourceState(); void analyze(); }} />}<textarea ref={pasteRef} onChange={resetSourceState} onBlur={() => void analyze()} className={`${mode === 'paste' ? 'block' : 'hidden'} w-full h-56 resize-y bg-gray-900 border border-gray-600 rounded p-3 text-xs text-gray-200 font-mono`} /></div>
      <div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />STEP7 通讯点表</label><ImportFileButton inputRef={tableRef} accept=".xlsx,.xls" buttonText="导入通讯点表" /></div>
    </div>
    {analysis && <div className="border border-gray-700 bg-gray-800/50 rounded px-3 py-2 space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium text-gray-200">设备类型：{analysis.deviceType}</span>
        <span className="text-gray-400">当前 {analysis.blocks.length} DB，单 DB 1 SPARE + {analysis.structuresPerDb} UDT</span>
        <label className="ml-auto flex items-center gap-2 text-gray-400">新增 <input type="number" min={1} step={1} value={addCount} onChange={(e) => { setAddCount(Number(e.target.value)); setPendingExtension(null); }} className="w-16 bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white" /> DB</label>
        <button onClick={() => void requestExtension()} className="px-3 py-1 bg-orange-500 rounded text-white">扩展</button>
      </div>
      {extensionStartDb !== null && <div className="border border-yellow-500/50 bg-yellow-900/20 rounded p-2 text-yellow-200 space-y-2">
        <p>请在目标 STEP7 CPU 的完整块清单中核对所选 DB 编号。</p>
        <label className="flex flex-wrap items-center gap-2">安全起始 DB <input type="number" min={1} step={1} value={extensionStartDb} onChange={(e) => setExtensionStartDb(Number(e.target.value))} className="w-20 bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white" /><span>拟新增 {describeStep7DbExtension(extensionStartDb, addCount)}</span></label>
        <div className="flex gap-2"><button onClick={() => void extend()} className="px-3 py-1 bg-orange-500 rounded text-white">确认扩展</button><button onClick={() => setExtensionStartDb(null)} className="px-3 py-1 bg-gray-700 rounded text-white">取消</button></div>
      </div>}
    </div>}
    <div className="flex gap-3"><button onClick={clear} title="清除已导入的源码、表格和结果" className="flex items-center gap-2 px-3 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white"><Trash2 size={16} />清除</button><button onClick={() => void process()} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm font-medium text-white"><Play size={16} />写入注释</button>{result && <><button onClick={() => void copy()} className="flex items-center gap-2 px-4 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button><button onClick={download} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Download size={16} />下载 TXT</button></>}</div>
    {error && <div className="flex gap-2 p-3 bg-red-900/30 border border-red-500/40 rounded text-red-300 text-sm"><AlertCircle size={16} />{error}</div>}{logs.length > 0 && <div className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 space-y-1">{logs.map((log, i) => <div key={i}>{log}</div>)}</div>}{result && <pre className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 font-mono max-h-96 overflow-auto whitespace-pre-wrap">{result.slice(0, 2000)}{result.length > 2000 ? '\n...' : ''}</pre>}
  </div>;
};
