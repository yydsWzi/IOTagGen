import React, { useRef, useState } from 'react';
import { STEP7_BLOCKS, renumberStep7Call, renumberStep7Function } from './Step7BlockNumbers';
import * as XLSX from 'xlsx-js-style';
import { AlertCircle, Check, Copy, Download, FileSpreadsheet, FileText, Info, Play, Trash2 } from 'lucide-react';
import { isIODetailHeaderRow } from '../../export/template/WorkbookTemplateContract';
import { getExcelCellString, hasExcelCellStrikethrough, restoreImportedStrikethrough } from '../../export/tools/ExcelCellUtils';
import { Step7IOListPicker, type Step7IOListSelection, getStep7IOAllowedSheets, getStep7IOPLCOptions } from './Step7IOListContext';

interface EmoItem { id: string; tag: string; description: string; ncAddress?: string; noAddress?: string; }
interface NetworkBlock { start: number; end: number; id: string; isGlobal: boolean; }

function parseAddress(value: string): string {
  const match = value.trim().match(/^I(\d+)\.(\d+)$/i);
  if (!match || Number(match[2]) > 7) throw new Error(`IO 地址格式错误：${value}，必须为 I字节.位 的绝对地址`);
  return `DB3.DBX${match[1].padStart(5, ' ')}.${match[2]}`;
}

export function readCommunication(workbook: XLSX.WorkBook): Map<string, string> {
  const sheets = workbook.SheetNames.filter((name) => name.trim().toUpperCase().startsWith('EMO'));
  if (!sheets.length) throw new Error('通讯点表中未找到以 EMO 开头的工作表');
  const result = new Map<string, string>();
  for (const name of sheets) {
    const sheet = workbook.Sheets[name];
    if (String(sheet?.B2?.v ?? '').trim() !== 'IO-LIST-Tagname' || String(sheet?.E2?.v ?? '').trim() !== 'PLC-Tagname') {
      throw new Error(`${name} 表头错误：B2 必须为 IO-LIST-Tagname，E2 必须为 PLC-Tagname`);
    }
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    for (let r = 2; r <= range.e.r; r++) {
      const id = getExcelCellString(sheet[XLSX.utils.encode_cell({ r, c: 4 })]).toUpperCase();
      const tagCell = sheet[XLSX.utils.encode_cell({ r, c: 1 })];
      const tag = hasExcelCellStrikethrough(tagCell) ? '' : getExcelCellString(tagCell);
      if (!id) continue;
      if (id.startsWith('EMO') && !/^EMO\d+$/i.test(id) && id !== 'GMS_GASRM_EMO_MASTER') {
        throw new Error(`${name}!E${r + 1} 的 PLC-Tagname「${id}」格式错误，应为 EMO编号 或 GMS_GASRM_EMO_MASTER`);
      }
      if (!/^EMO\d+$/i.test(id) && id !== 'GMS_GASRM_EMO_MASTER') continue;
      if (result.has(id)) throw new Error(`通讯点表 PLC-Tagname 重复：${id}`);
      result.set(id, tag);
    }
  }
  if (!result.has('GMS_GASRM_EMO_MASTER')) throw new Error('通讯点表 E 列缺少 GMS_GASRM_EMO_MASTER');
  const numbers = [...result.keys()].filter((id) => /^EMO\d+$/i.test(id)).map((id) => Number(id.match(/\d+$/)?.[0])).sort((a, b) => a - b);
  for (let i = 0; i < numbers.length; i++) if (numbers[i] !== i + 1) throw new Error('通讯点表 E 列 EMO 编号必须从 EMO001 开始连续，不能缺少中间编号');
  return result;
}

function readIo(workbook: XLSX.WorkBook, tags: Map<string, string>, allowedSheets?: Set<string>): Map<string, EmoItem> {
  const result = new Map<string, EmoItem>();
  for (const name of workbook.SheetNames) {
    if (allowedSheets && !allowedSheets.has(name)) continue;
    const sheet = workbook.Sheets[name];
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    for (let r = 1; r <= range.e.r; r++) {
      if (isIODetailHeaderRow(sheet, r)) continue;
      const equipment = String(sheet[XLSX.utils.encode_cell({ r, c: 17 })]?.v ?? '').trim();
      const type = String(sheet[XLSX.utils.encode_cell({ r, c: 16 })]?.v ?? '').trim().toUpperCase();
      if (!equipment || !/^EMO(?:_NC|_NO)?$/i.test(type)) continue;
      const tag = String(sheet[XLSX.utils.encode_cell({ r, c: 14 })]?.v ?? '').trim();
      const address = parseAddress(String(sheet[XLSX.utils.encode_cell({ r, c: 9 })]?.v ?? ''));
      const desc = String(sheet[XLSX.utils.encode_cell({ r, c: 15 })]?.v ?? '').trim()
        .replace(/\[[^\]]*(?:常开|常闭)[^\]]*\]/g, '')
        .replace(/[_\s]*(?:常开|常闭)触点\s*$/g, '')
        .trim();
      const emoId = [...tags.entries()].find(([, value]) => value === equipment)?.[0];
      if (!emoId) continue;
      const item = result.get(emoId) || { id: emoId, tag: equipment, description: '', ncAddress: undefined, noAddress: undefined };
      const isNc = /_NC$/i.test(tag);
      const isNo = /_NO$/i.test(tag);
      if (!isNc && !isNo) continue;
      const key = isNc ? 'ncAddress' : 'noAddress';
      if (item[key]) throw new Error(`IO 表中 ${emoId} 的 ${isNc ? 'NC' : 'NO'} 点位重复`);
      item[key] = address;
      if (desc) item.description = desc;
      result.set(emoId, item);
    }
  }
  return result;
}

function findNetworks(lines: string[]): NetworkBlock[] {
  const blocks: NetworkBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^NETWORK\s*$/i.test(lines[i].trim())) continue;
    let end = i + 1; while (end < lines.length && !/^NETWORK\s*$/i.test(lines[end].trim()) && !/^END_FUNCTION\s*$/i.test(lines[end].trim())) end++;
    const body = lines.slice(i, end).join('\n');
    const call = body.match(/CALL\s+FC\s+(?:120|111)\s*\(([\s\S]*?)\);/i);
    const match = call?.[1].match(/EMO\s*:=\s*DB\d+\.([A-Za-z0-9_]+)/i);
    const id = match?.[1] || '';
    blocks.push({ start: i, end, id, isGlobal: /GMS_GASRM_EMO_MASTER/i.test(id) });
    i = end - 1;
  }
  return blocks;
}

function processSource(source: string, comm: Map<string, string>, io: Map<string, EmoItem>): { text: string; warnings: string[] } {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  if (lines.filter((line) => /^\s*BEGIN\s*$/i.test(line)).length !== 1 || lines.filter((line) => /^\s*END_FUNCTION\s*$/i.test(line)).length !== 1) {
    throw new Error('STL 源文件必须且只能包含一个 BEGIN 和一个 END_FUNCTION');
  }
  const outerFunctions = lines.filter((line) => /^\s*FUNCTION\s+FC\s+\d+\s*:/i.test(line));
  if (outerFunctions.length !== 1) throw new Error('EMO 源码必须且只能包含一个外层 FUNCTION FC');
  const networks = findNetworks(lines); if (!networks.length || !networks[0].isGlobal) throw new Error('第一个 NETWORK 必须包含 GMS_GASRM_EMO_MASTER 全局 EMO');
  const warnings: string[] = []; const active = [...comm.entries()].filter(([id, tag]) => id.toUpperCase() === 'GMS_GASRM_EMO_MASTER' || (/^EMO\d+$/i.test(id) && tag.trim() !== '')).map(([id]) => id.toUpperCase());
  const out: string[] = lines.slice(0, networks[0].start); let templateNetwork = '';
  for (const network of networks) {
    const block = lines.slice(network.start, network.end); const body = block.join('\n'); const call = body.match(/CALL\s+FC\s+(?:120|111)\s*\(([\s\S]*?)\);/i); const match = call?.[1].match(/EMO\s*:=\s*DB(\d+)\.([A-Za-z0-9_]+)/i); if (!match) { out.push(...block); continue; }
    const id = match[2].toUpperCase(); const item = io.get(id); const isGlobal = id === 'GMS_GASRM_EMO_MASTER';
    if (!isGlobal && !active.includes(id)) continue;
    if (!isGlobal && !/^EMO\d+$/i.test(id)) { out.push(...block); continue; }
    let updated = renumberStep7Call(block.join(newline), STEP7_BLOCKS.emo.inner, STEP7_BLOCKS.emo.legacyInner)
      .replace(/(\bEMO\s*:=\s*DB)\d+(?=\.)/i, (_match, prefix) => prefix + STEP7_BLOCKS.emo.db)
      .replace(/(\bLAU\d+\s*:=\s*DB)14(?=\.SPARE\b)/gi, (_match, prefix) => prefix + STEP7_BLOCKS.lau.db);
    if (!isGlobal && /^EMO\d+$/i.test(id)) templateNetwork = updated;
    if ([...updated.matchAll(/^\s*A\s+DB\d+\.DBX\s+\d+\.\d+\s*;/gim)].length < 2) throw new Error(`${id} 网络缺少 NC/NO 绝对地址输入，请勿使用符号地址源码`);
    const title = isGlobal ? `全厂主EMO ${item?.description || ''}`.trimEnd() : `${id} ${item?.description || ''}`.trimEnd();
    updated = updated.replace(/^TITLE\s*=.*$/im, `TITLE =${title}`);
    if (!item) { warnings.push(`${id} 未找到 IO 表对应点位`); out.push(...updated.split(newline)); continue; }
    if (item.ncAddress) updated = updated.replace(/(NC_IN\s*:=\s*L\s+0\.0;)/i, '$1').replace(/(^\s*A\s+)DB\d+\.DBX\s+[^;]+(?=;[ \t]*$)/im, `$1${item.ncAddress}`);
    else warnings.push(`${id} 缺少 NC 点位`);
    if (item.noAddress) { const occurrences = [...updated.matchAll(/(^\s*A\s+)DB\d+\.DBX\s+[^;]+(?=;[ \t]*$)/gim)]; if (occurrences.length > 1) { const pos = occurrences[1].index!; const before = updated.slice(0, pos); const after = updated.slice(pos); updated = before + after.replace(/(^\s*A\s+)DB\d+\.DBX\s+[^;]+(?=;[ \t]*$)/im, `$1${item.noAddress}`); } } else warnings.push(`${id} 缺少 NO 点位`);
    updated = updated.replace(/(LAU\d+\s*:=\s*)DB\d+\.[A-Za-z0-9_]+/gi, (_match, prefix) => prefix + `DB${STEP7_BLOCKS.lau.db}.SPARE`).replace(/(GE\d+\s*:=\s*)DB\d+\.[A-Za-z0-9_]+/gi, (_match, prefix) => `${prefix}DB${STEP7_BLOCKS.geSpareDb}.SPARE`);
    out.push(...updated.split(newline));
  }
  const existing = new Set(networks.map((network) => network.id.toUpperCase()));
  for (const id of active.filter((value) => /^EMO\d+$/i.test(value) && !existing.has(value))) {
    if (!templateNetwork) throw new Error(`无法为 ${id} 扩展网络：源码中没有可复制的 EMO 网络模板`);
    const item = io.get(id); let updated = templateNetwork.replace(/(EMO\s*:=\s*DB\d+\.)EMO\d+/i, `$1${id}`);
    const title = `${id} ${item?.description || ''}`.trimEnd(); updated = updated.replace(/^TITLE\s*=.*$/im, `TITLE =${title}`);
    if (item?.ncAddress) updated = updated.replace(/(^\s*A\s+)DB\d+\.DBX\s+[^;]+(?=;[ \t]*$)/im, `$1${item.ncAddress}`);
    if (item?.noAddress) { const occurrences = [...updated.matchAll(/(^\s*A\s+)DB\d+\.DBX\s+[^;]+(?=;[ \t]*$)/gim)]; if (occurrences.length > 1) { const pos = occurrences[1].index!; updated = updated.slice(0, pos) + updated.slice(pos).replace(/(^\s*A\s+)DB\d+\.DBX\s+[^;]+(?=;[ \t]*$)/im, `$1${item.noAddress}`); } }
    updated = updated.replace(/(LAU\d+\s*:=\s*)DB\d+\.[A-Za-z0-9_]+/gi, (_match, prefix) => prefix + `DB${STEP7_BLOCKS.lau.db}.SPARE`).replace(/(GE\d+\s*:=\s*)DB\d+\.[A-Za-z0-9_]+/gi, (_match, prefix) => `${prefix}DB${STEP7_BLOCKS.geSpareDb}.SPARE`);
    out.push(...updated.split(newline));
  }
  out.push(...lines.slice(networks[networks.length - 1].end));
  const output = renumberStep7Function(out.join(newline), STEP7_BLOCKS.emo.outer);
  if (!new RegExp(`^\\s*FUNCTION\\s+FC\\s+${STEP7_BLOCKS.emo.outer}\\s*:`, 'im').test(output)) {
    throw new Error(`EMO 输出外层编号必须为 FC${STEP7_BLOCKS.emo.outer}`);
  }
  const outputCalls = [...output.matchAll(/CALL\s+FC\s+(\d+)\s*\(([\s\S]*?)\);/gi)];
  for (const call of outputCalls) {
    const reference = call[2].match(/EMO\s*:=\s*DB(\d+)\.([A-Za-z0-9_]+)/i);
    if (!reference) continue;
    if (Number(call[1]) !== STEP7_BLOCKS.emo.inner || Number(reference[1]) !== STEP7_BLOCKS.emo.db) {
      throw new Error(`EMO 网络编号不一致：要求 CALL FC${STEP7_BLOCKS.emo.inner} 和 DB${STEP7_BLOCKS.emo.db} 结构体引用，实际为 CALL FC${call[1]} 和 DB${reference[1]}.${reference[2]}`);
    }
  }
  return { text: output, warnings };
}

export const EMOSyncTool: React.FC = () => {
  const sourceRef = useRef<HTMLInputElement>(null); const tableRef = useRef<HTMLInputElement>(null); const ioRef = useRef<HTMLInputElement>(null); const pasteRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'file' | 'paste'>('file'); const [result, setResult] = useState(''); const [error, setError] = useState(''); const [logs, setLogs] = useState<string[]>([]); const [copied, setCopied] = useState(false);
  const [ioSelection, setIoSelection] = useState<Step7IOListSelection>({ options: [], selectedIndex: 0 });
  const readSource = async () => { if (mode === 'paste') { const text = pasteRef.current?.value || ''; if (!text) throw new Error('请先粘贴 STL 源码'); return text; } const file = sourceRef.current?.files?.[0]; if (!file) throw new Error('请选择 STL 源码文件'); return file.text(); };
  const process = async () => { setError(''); setLogs([]); try { const table = tableRef.current?.files?.[0]; const io = ioRef.current?.files?.[0]; if (!table || !io) throw new Error('请选择 STEP7 通讯点表和 IO-List Excel'); const commBook = XLSX.read(await table.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true }); restoreImportedStrikethrough(commBook); const ioBook = XLSX.read(await io.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true }); restoreImportedStrikethrough(ioBook); const effectiveSelection = ioSelection.options.length ? ioSelection : { options: getStep7IOPLCOptions(ioBook), selectedIndex: 0 }; if (effectiveSelection.error) throw new Error(effectiveSelection.error); const allowedSheets = getStep7IOAllowedSheets(ioBook, effectiveSelection); const comm = readCommunication(commBook); const items = readIo(ioBook, comm, allowedSheets); const processed = processSource(await readSource(), comm, items); setResult(processed.text); setLogs([`读取通讯点 ${comm.size} 条`, `读取 EMO 点位 ${items.size} 个`, ...processed.warnings]); } catch (e: any) { setError(e.message); } };
  const clear = () => { [sourceRef, tableRef, ioRef].forEach((ref) => { if (ref.current) ref.current.value = ''; }); if (pasteRef.current) pasteRef.current.value = ''; setIoSelection({ options: [], selectedIndex: 0 }); setResult(''); setError(''); setLogs([]); setCopied(false); };
  const copy = async () => { await navigator.clipboard.writeText(result); setCopied(true); }; const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([result], { type: 'text/plain;charset=utf-8' })); a.download = 'EMO_FC.txt'; a.click(); };
  return <div className="space-y-5"><div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300"><Info size={18} className="text-orange-400 flex-shrink-0" /><p>仅支持绝对地址形式的 STL 源文件，请不要使用符号地址的 STL 源文件。LAU 和 GE 接口将恢复为 SPARE，生成后请在 STEP7 中手动补充。</p></div><div className="grid grid-cols-1 sm:grid-cols-3 gap-4"><div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileText size={16} className="text-orange-400" />STL 源码</label><div className="inline-flex bg-gray-800 border border-gray-600 rounded p-0.5"><button onClick={() => setMode('file')} className={`px-3 py-1 text-xs rounded ${mode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>文件</button><button onClick={() => setMode('paste')} className={`px-3 py-1 text-xs rounded ${mode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>粘贴</button></div><input ref={sourceRef} type="file" accept=".txt" className={`${mode === 'file' ? 'block' : 'hidden'} w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white`} /><textarea ref={pasteRef} className={`${mode === 'paste' ? 'block' : 'hidden'} w-full h-56 bg-gray-900 border border-gray-600 rounded p-3 text-xs text-gray-200 font-mono`} /></div><div className="space-y-2"><label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />STEP7 通讯点表</label><input ref={tableRef} type="file" accept=".xlsx,.xls" className="block w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white" /></div><div className="space-y-2"><Step7IOListPicker inputRef={ioRef} selection={ioSelection} onSelectionChange={setIoSelection} /></div></div><div className="flex gap-3"><button onClick={clear} className="flex items-center gap-2 px-3 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white"><Trash2 size={16} />清除</button><button onClick={() => void process()} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Play size={16} />写入注释</button>{result && <><button onClick={() => void copy()} className="flex items-center gap-2 px-4 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button><button onClick={download} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Download size={16} />下载 TXT</button></>}</div>{error && <div className="flex gap-2 p-3 bg-red-900/30 border border-red-500/40 rounded text-red-300 text-sm"><AlertCircle size={16} />{error}</div>}{logs.length > 0 && <div className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 space-y-1">{logs.map((log, index) => <div key={index}>{log}</div>)}</div>}{result && <pre className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 font-mono max-h-96 overflow-auto whitespace-pre-wrap">{result.slice(0, 2000)}{result.length > 2000 ? '\n...' : ''}</pre>}</div>;
};
