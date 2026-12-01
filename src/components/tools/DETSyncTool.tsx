import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx-js-style';
import { AlertCircle, Check, Copy, Download, FileSpreadsheet, FileText, Info, Play, Trash2 } from 'lucide-react';
import { hasExcelCellStrikethrough, restoreImportedStrikethrough } from '../../export/tools/ExcelCellUtils';
import {
  completeExistingDbStructures,
  DbStructureAssignment,
  nestedStructDeclarationEnd,
  parseCommunicationDbNumber,
} from './Step7DbStructureCompletion';

type DetKind = 'normal' | 'oxygen';

interface DetStructure {
  name: string;
  kind: DetKind | 'unknown';
  prefix: string;
}

interface DetDbBlock {
  dbNumber: number;
  start: number;
  end: number;
  structures: DetStructure[];
}

interface PendingDetExtension {
  addDbCount: number;
  addKind: DetKind;
  startDb: number;
}

function classifyDetName(name: string): DetStructure {
  if (/^DET_O2_\d+$/i.test(name)) return { name, kind: 'oxygen', prefix: 'DET_O2_' };
  if (/^DET_TAPE_\d+$/i.test(name)) return { name, kind: 'normal', prefix: 'DET_TAPE_' };
  if (/^DET\d+$/i.test(name)) return { name, kind: 'normal', prefix: 'DET' };
  const prefix = name.replace(/\d+$/, '');
  return { name, kind: 'unknown', prefix };
}

export function analyzeDetSource(text: string): { blocks: DetDbBlock[]; unknownPrefixes: string[] } {
  const lines = text.split(/\r?\n/);
  const blocks: DetDbBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const dbMatch = lines[i].match(/^\s*DATA_BLOCK\s+DB\s+(\d+)\s*$/i);
    if (!dbMatch) continue;
    let end = i + 1;
    while (end < lines.length && !/^\s*END_DATA_BLOCK\s*$/.test(lines[end])) end++;
    if (end >= lines.length) throw new Error(`DB ${dbMatch[1]} 缺少 END_DATA_BLOCK`);
    const structures: DetStructure[] = [];
    for (let row = i + 1; row < end; row++) {
      const match = lines[row].match(/^\s*(DET[A-Za-z0-9_]*\d+)\s*:\s*STRUCT\b/);
      if (match) structures.push(classifyDetName(match[1]));
    }
    const spareCount = lines.slice(i + 1, end).filter((line) => /^\s*SPARE\s*:\s*STRUCT\b/.test(line)).length;
    if (spareCount !== 1 || structures.length === 0 || structures.length > 80) {
      throw new Error(`DB ${dbMatch[1]} 必须包含 1 个 SPARE 和 1-80 个 DET 结构体，当前为 ${spareCount} + ${structures.length}`);
    }
    blocks.push({ dbNumber: Number(dbMatch[1]), start: i, end, structures });
    i = end;
  }
  if (blocks.length === 0) throw new Error('未识别到包含 DET 结构体的 DATA_BLOCK');
  const unknownPrefixes = Array.from(new Set(blocks.flatMap((block) =>
    block.structures.filter((item) => item.kind === 'unknown').map((item) => item.prefix),
  )));
  return { blocks, unknownPrefixes };
}

interface DetCommunicationData {
  comments: Map<string, string>;
  assignments: DbStructureAssignment[];
}

export function parseDetCommunicationData(workbook: XLSX.WorkBook): DetCommunicationData {
  const sheetNames = workbook.SheetNames.filter((name) => name.toUpperCase().startsWith('DET'));
  if (sheetNames.length === 0) throw new Error('通讯点表中未找到以 DET 开头的工作表');
  const comments = new Map<string, string>();
  const assignments: DbStructureAssignment[] = [];
  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const b2 = String(sheet?.B2?.v ?? '').trim();
    const e2 = String(sheet?.E2?.v ?? '').trim();
    if (b2 !== 'IO-LIST-Tagname' || e2 !== 'PLC-Tagname') {
      throw new Error(`${sheetName} 格式错误：B2 必须为 IO-LIST-Tagname，E2 必须为 PLC-Tagname`);
    }
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    for (let row = 2; row <= range.e.r; row++) {
      const plcName = String(sheet[XLSX.utils.encode_cell({ r: row, c: 4 })]?.v ?? '').trim();
      if (!plcName.toUpperCase().startsWith('DET')) continue;
      const isDeleted = Array.from({ length: 4 }, (_, offset) =>
        sheet[XLSX.utils.encode_cell({ r: row, c: 1 + offset })],
      ).some(hasExcelCellStrikethrough);
      const comment = String(sheet[XLSX.utils.encode_cell({ r: row, c: 1 })]?.v ?? '').trim().replace(/[\r\n]/g, '');
      if (comments.has(plcName)) throw new Error(`PLC-Tagname 重复：${plcName}`);
      comments.set(plcName, isDeleted ? '' : comment);
      const dbValue = String(sheet[XLSX.utils.encode_cell({ r: row, c: 5 })]?.v ?? '').trim();
      assignments.push({
        name: plcName,
        dbNumber: parseCommunicationDbNumber(dbValue, `${sheetName}!F${row + 1}`),
      });
    }
  }
  return { comments, assignments };
}

export function parseDetCommunicationWorkbook(workbook: XLSX.WorkBook): Map<string, string> {
  return parseDetCommunicationData(workbook).comments;
}

export function completeDetStructures(text: string, assignments: DbStructureAssignment[]) {
  const completed = completeExistingDbStructures(text, assignments, {
    declarationName: (line) => line.match(/^\s*(DET[A-Za-z0-9_]*\d+)\s*:\s*STRUCT\b/i)?.[1] || null,
    declarationEnd: nestedStructDeclarationEnd,
    chooseTemplate: (targetName, templates) => {
      const target = classifyDetName(targetName);
      return templates.find((template) => classifyDetName(template.name).prefix.toUpperCase() === target.prefix.toUpperCase())
        || templates.find((template) => classifyDetName(template.name).kind === target.kind);
    },
  });
  analyzeDetSource(completed.text);
  return completed;
}

export function writeDetComments(text: string, comments: Map<string, string>): { text: string; matched: number; missing: string[] } {
  let matched = 0;
  const missing: string[] = [];
  const result = text.replace(
    /^(\s*)(DET[A-Za-z0-9_]*\d+)(\s*:\s*STRUCT\b)([^\r\n]*)$/gim,
    (line, indent: string, name: string, declaration: string, tail: string) => {
      if (!comments.has(name)) {
        missing.push(name);
        return line;
      }
      const comment = comments.get(name) || '';
      const commentIndex = tail.indexOf('//');
      const spacing = commentIndex >= 0 ? tail.slice(0, commentIndex) : tail;
      matched++;
      return `${indent}${name}${declaration}${spacing}//${comment}`;
    },
  );
  return { text: result, matched, missing };
}

export function extendDetDbBlocks(
  text: string,
  addCount: number,
  kind: DetKind,
  unknownKinds: Record<string, DetKind>,
  startDb?: number,
): string {
  if (!Number.isInteger(addCount) || addCount < 1) throw new Error('新增 DB 块数必须是正整数');
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const analysis = analyzeDetSource(text);
  const resolvedKind = (item: DetStructure): DetKind => item.kind === 'unknown' ? unknownKinds[item.prefix] : item.kind;
  const templates = analysis.blocks.filter((block) =>
    block.structures.length === 80 && block.structures.every((item) => resolvedKind(item) === kind));
  if (templates.length === 0) throw new Error(`没有可用于扩展的${kind === 'oxygen' ? '氧气' : '普通'} DET DB 模板`);
  const template = templates[templates.length - 1];
  const templateLines = lines.slice(template.start, template.end + 1);
  const maxDb = Math.max(...analysis.blocks.map((block) => block.dbNumber));
  const firstDb = startDb ?? maxDb + 1;
  const sameKindStructures = analysis.blocks.flatMap((block) => block.structures)
    .filter((item) => resolvedKind(item) === kind);
  let nextIndex = Math.max(...sameKindStructures.map((item) => Number(item.name.match(/(\d+)$/)?.[1] || 0))) + 1;
  const output = [...lines];
  const appended: string[] = [];
  for (let dbOffset = 1; dbOffset <= addCount; dbOffset++) {
    const replacements = new Map<string, string>();
    template.structures.forEach((item) => {
      const width = item.name.match(/(\d+)$/)?.[1].length || 3;
      replacements.set(item.name, `${item.prefix}${String(nextIndex++).padStart(width, '0')}`);
    });
    const cloned = templateLines.map((line, index) => {
      let updated = index === 0
        ? line.replace(/(DATA_BLOCK\s+DB\s+)\d+/i, `$1${firstDb + dbOffset - 1}`)
        : line;
      replacements.forEach((replacement, source) => {
        updated = updated.replace(new RegExp(`\\b${source}\\b`, 'g'), replacement);
      });
      if (/^\s*DET[A-Za-z0-9_]*\d+\s*:\s*STRUCT\b/.test(updated)) {
        updated = updated.replace(/\/\/.*$/, '//');
      }
      return updated;
    });
    if (appended.length > 0 || (output.length > 0 && output[output.length - 1] !== '')) appended.push('');
    appended.push(...cloned);
  }
  return [...output, ...appended].join(newline);
}

export const DETSyncTool: React.FC = () => {
  const sourceFileRef = useRef<HTMLInputElement>(null);
  const tableFileRef = useRef<HTMLInputElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const [sourceMode, setSourceMode] = useState<'file' | 'paste'>('file');
  const [analysis, setAnalysis] = useState<ReturnType<typeof analyzeDetSource> | null>(null);
  const [unknownKinds, setUnknownKinds] = useState<Record<string, DetKind>>({});
  const [result, setResult] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [addDbCount, setAddDbCount] = useState(1);
  const [addKind, setAddKind] = useState<DetKind>('normal');
  const [extensionStartDb, setExtensionStartDb] = useState<number | null>(null);
  const [pendingExtension, setPendingExtension] = useState<PendingDetExtension | null>(null);
  // workingSource 只保存已完成处理的源码；扩展参数在 pendingExtension 中等待“写入注释”统一执行。
  const [workingSource, setWorkingSource] = useState<string | null>(null);

  const readSource = async () => {
    if (workingSource !== null) return workingSource;
    if (sourceMode === 'paste') {
      const value = pasteRef.current?.value || '';
      if (!value) throw new Error('请先粘贴 STL 源码');
      return value;
    }
    const file = sourceFileRef.current?.files?.[0];
    if (!file) throw new Error('请选择 STL 源码文件');
    return file.text();
  };

  const analyze = async () => {
    try {
      const text = sourceMode === 'paste' ? pasteRef.current?.value || '' : await sourceFileRef.current?.files?.[0]?.text();
      if (!text) return;
      const next = analyzeDetSource(text);
      setAnalysis(next);
      setUnknownKinds({});
      setError('');
    } catch (e: any) {
      setAnalysis(null);
      setError(e.message);
    }
  };

  const process = async () => {
    setError(''); setLogs([]); setCopied(false);
    try {
      if (analysis?.unknownPrefixes.some((prefix) => !unknownKinds[prefix])) throw new Error('请先指定额外 DET 前缀的结构类型');
      const table = tableFileRef.current?.files?.[0];
      if (!table) throw new Error('请选择 STEP7 通讯点表');
      const source = await readSource();
      const sourceWithExtension = pendingExtension
        ? extendDetDbBlocks(source, pendingExtension.addDbCount, pendingExtension.addKind, unknownKinds, pendingExtension.startDb)
        : source;
      const workbook = XLSX.read(await table.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(workbook);
      const communication = parseDetCommunicationData(workbook);
      const completed = completeDetStructures(sourceWithExtension, communication.assignments);
      const written = writeDetComments(completed.text, communication.comments);
      setWorkingSource(written.text);
      setResult(written.text);
      setPendingExtension(null);
      setAnalysis(analyzeDetSource(written.text));
      setLogs([
        `读取映射 ${communication.comments.size} 条`,
        `补充声明和初值 ${completed.added.length} 个${completed.added.length ? `：${completed.added.join('、')}` : ''}`,
        ...(completed.ignoredDbNumbers.length ? [`源码未包含，跳过 ${completed.ignoredDbNumbers.map((db) => `DB${db}`).join('、')}`] : []),
        `写入/清空注释 ${written.matched} 条`,
        ...(written.missing.length ? [`未匹配 ${written.missing.length} 个：${written.missing.join('、')}`] : []),
      ]);
    } catch (e: any) { setError(e.message); }
  };

  const requestExtension = async () => {
    setError('');
    try {
      if (analysis?.unknownPrefixes.some((prefix) => !unknownKinds[prefix])) throw new Error('请先指定额外 DET 前缀的结构类型');
      const maxDb = analysis ? Math.max(...analysis.blocks.map((block) => block.dbNumber)) : 0;
      setExtensionStartDb(maxDb + 1);
    } catch (e: any) { setError(e.message); }
  };
  const extend = async () => {
    setError(''); setCopied(false);
    try {
      if (!extensionStartDb || !Number.isInteger(extensionStartDb) || extensionStartDb < 1) throw new Error('安全起始 DB 编号必须是正整数');
      setPendingExtension({ addDbCount, addKind, startDb: extensionStartDb });
      // 确认扩展只保存参数，不克隆源码或生成结果；实际扩展与注释写入由“写入注释”统一执行。
      setResult('');
      setLogs((items) => [...items, `已确认扩展 ${addDbCount} 个 DB 块（${Array.from({ length: addDbCount }, (_, index) => extensionStartDb + index).join('、')}）；请点击“写入注释”执行扩展并生成最终结果`]);
      setExtensionStartDb(null);
    } catch (e: any) { setError(e.message); }
  };

  const clear = () => {
    if (sourceFileRef.current) sourceFileRef.current.value = '';
    if (tableFileRef.current) tableFileRef.current.value = '';
    if (pasteRef.current) pasteRef.current.value = '';
    setAnalysis(null); setUnknownKinds({}); setResult(''); setLogs([]); setError(''); setCopied(false); setExtensionStartDb(null);
    setWorkingSource(null); setPendingExtension(null);
  };

  const copy = async () => { await navigator.clipboard.writeText(result); setCopied(true); };
  const download = () => {
    const url = URL.createObjectURL(new Blob([result], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'DET_ALL.txt'; anchor.click(); URL.revokeObjectURL(url);
  };

  return <div className="space-y-5">
    <div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300"><Info size={18} className="text-orange-400 flex-shrink-0" /><p>仅适用于非 UDT 结构体。通讯点表中以 DET 开头的 Sheet 必须确保 PLC-Tagname 和 F 列实际 DB 正确；源码数量不足时会在对应 DB 内补齐声明和 BEGIN 初值。B:E 任一单元格带删除线时不写入注释，并会清除源码中已有的行尾注释。</p></div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileText size={16} className="text-orange-400" />STL 源码</label>
        <div className="inline-flex bg-gray-800 border border-gray-600 rounded p-0.5"><button onClick={() => { setSourceMode('file'); setWorkingSource(null); setPendingExtension(null); setAnalysis(null); setResult(''); }} className={`px-3 py-1 text-xs rounded ${sourceMode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>文件</button><button onClick={() => { setSourceMode('paste'); setWorkingSource(null); setPendingExtension(null); setAnalysis(null); setResult(''); }} className={`px-3 py-1 text-xs rounded ${sourceMode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>粘贴</button></div>
        <input ref={sourceFileRef} type="file" accept=".txt" onChange={() => { setWorkingSource(null); setPendingExtension(null); setResult(''); void analyze(); }} className={`${sourceMode === 'file' ? 'block' : 'hidden'} w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white`} />
        <textarea ref={pasteRef} onChange={() => { setWorkingSource(null); setPendingExtension(null); setAnalysis(null); setResult(''); }} onBlur={() => void analyze()} className={`${sourceMode === 'paste' ? 'block' : 'hidden'} w-full h-56 bg-gray-900 border border-gray-600 rounded p-3 text-xs text-gray-200 font-mono`} />
      </div>
      <div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />STEP7 通讯点表</label><input ref={tableFileRef} type="file" accept=".xlsx,.xls" className="block w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white" /></div>
    </div>
    {analysis && <div className="border border-gray-700 bg-gray-800/50 rounded px-3 py-2 space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-xs text-gray-300"><span>当前 {analysis.blocks.length} 个 DB</span><span>{analysis.blocks.reduce((total, block) => total + block.structures.length, 0)} 个 DET 结构体</span><span className="text-gray-500">每 DB：1 SPARE + 最多 80 DET</span></div>
      {analysis.unknownPrefixes.map((prefix) => <label key={prefix} className="inline-flex items-center gap-2 mr-3 text-xs text-yellow-300">未知类型 {prefix}<select value={unknownKinds[prefix] || ''} onChange={(e) => setUnknownKinds((v) => ({ ...v, [prefix]: e.target.value as DetKind }))} className="bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white"><option value="">请选择</option><option value="normal">普通</option><option value="oxygen">氧气</option></select></label>)}
      <div className="flex flex-wrap items-center gap-2 text-xs"><span className="text-gray-400">新增</span><input type="number" min={1} step={1} value={addDbCount} onChange={(e) => setAddDbCount(Number(e.target.value))} className="w-16 bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white" /><span className="text-gray-400">个 DB</span><select value={addKind} onChange={(e) => setAddKind(e.target.value as DetKind)} className="bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white"><option value="normal">普通结构</option><option value="oxygen">氧气结构</option></select><button onClick={() => void requestExtension()} className="px-3 py-1 bg-orange-500 hover:bg-orange-600 rounded text-white">扩展</button></div>
      {extensionStartDb !== null && <div className="border border-yellow-500/50 bg-yellow-900/20 rounded p-2 text-xs text-yellow-200 space-y-2"><p>安全确认：请确认以下 DB 编号在 STEP7 中均未被占用，否则可能覆盖现有程序 DB 且无法复原。</p><label className="flex items-center gap-2">安全起始 DB<input type="number" min={1} step={1} value={extensionStartDb} onChange={(e) => setExtensionStartDb(Number(e.target.value))} className="w-20 bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white" /><span>将新增：{Number.isInteger(addDbCount) && addDbCount > 0 ? Array.from({ length: addDbCount }, (_, index) => (extensionStartDb || 0) + index).join('、') : '请先填写有效的新增数量'}</span></label><div className="flex gap-2"><button onClick={() => void extend()} className="px-3 py-1 bg-orange-500 rounded text-white">确认扩展</button><button onClick={() => setExtensionStartDb(null)} className="px-3 py-1 bg-gray-700 rounded text-white">取消</button></div></div>}
    </div>}
    <div className="flex gap-3"><button onClick={clear} title="清除已导入的源码、表格和结果" className="flex items-center gap-2 px-3 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white"><Trash2 size={16} />清除</button><button onClick={() => void process()} className="flex items-center gap-2 px-4 py-2 bg-orange-500 hover:bg-orange-600 rounded text-sm font-medium text-white"><Play size={16} />写入注释</button>{result && <><button onClick={() => void copy()} className="flex items-center gap-2 px-4 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button><button onClick={download} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Download size={16} />下载 TXT</button></>}</div>
    {error && <div className="flex gap-2 p-3 bg-red-900/30 border border-red-500/40 rounded text-red-300 text-sm"><AlertCircle size={16} />{error}</div>}
    {logs.length > 0 && <div className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 space-y-1">{logs.map((log, index) => <div key={index}>{log}</div>)}</div>}
    {result && <pre className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 font-mono max-h-96 overflow-auto whitespace-pre-wrap">{result.slice(0, 2000)}{result.length > 2000 ? '\n...' : ''}</pre>}
  </div>;
};
