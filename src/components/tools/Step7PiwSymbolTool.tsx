import { useRef, useState } from 'react';
import { ArrowLeft, Download, FileText } from 'lucide-react';
import type { WorkBook } from 'xlsx-js-style';
import { generateStep7PiwSymbols, parsePiwAsc, type PiwAscSource } from '../../export/tools/Step7PiwSymbols';
import { downloadFile } from '../../lib/electronExport';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../BusyInteractionGuard';
import { getStep7IOAllowedSheets, Step7IOListPicker, type Step7IOListSelection } from './Step7IOListContext';

export function Step7PiwSymbolTool({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState('');
  const [source, setSource] = useState<PiwAscSource>();
  const [workbook, setWorkbook] = useState<WorkBook | null>(null);
  const [selection, setSelection] = useState<Step7IOListSelection>({ options: [], selectedIndex: -1 });
  const [result, setResult] = useState<ReturnType<typeof generateStep7PiwSymbols> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ioRef = useRef<HTMLInputElement>(null);

  const invalidate = () => {
    setResult(null);
    setError('');
  };

  const generate = async () => {
    if (!source || !workbook || selection.loading || selection.error || !selection.options[selection.selectedIndex]) return;
    invalidate();
    setBusy(true);
    try {
      await waitForBusyGuardPaint();
      const sheets = getStep7IOAllowedSheets(workbook, selection);
      setResult(generateStep7PiwSymbols(source, workbook, sheets));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'PIW 符号生成失败。');
    } finally {
      setBusy(false);
    }
  };

  const loadSource = async (file?: File) => {
    invalidate();
    setSource(undefined);
    setName('');
    if (!file) return;
    setBusy(true);
    try {
      await waitForBusyGuardPaint();
      const parsed = parsePiwAsc(new Uint8Array(await file.arrayBuffer()));
      setSource(parsed);
      setName(file.name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'ASC 解析失败。');
    } finally {
      setBusy(false);
    }
  };

  const summary = result && (result.bytes ? '生成完成。' : '存在冲突或重复，已停止导出。')
    + ' 原表 ' + result.recordCount + ' 条，新增 ' + result.added + ' 条，'
    + (result.bytes ? '更新注释 ' : '拟更新注释 ') + result.updated + ' 条，注释一致 ' + result.unchanged
    + ' 条，跳过无注释或删除线 AI 点位 ' + result.skipped + ' 条。';
  const notices = result ? [
    { label: '冲突', entries: result.conflicts, blocked: true },
    { label: '重复', entries: result.duplicates, blocked: true },
    { label: result.bytes ? '与原符号表的差异' : '与原符号表的差异（未写入）', entries: result.changes },
    { label: '原表 PIW 未匹配，保留原记录', entries: result.unmatched },
    { label: '注释超出 80 字节', entries: result.truncated.map((address) => 'PIW' + address) },
  ].filter(({ entries }) => entries.length > 0) : [];

  return (
    <div className="space-y-5 text-white">
      <BusyInteractionGuard active={busy} />
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} aria-label="返回 STEP7 工具" className="rounded p-1.5 text-gray-400 hover:bg-gray-700 hover:text-white">
          <ArrowLeft size={18} />
        </button>
        <h3 className="text-base font-semibold">PIW符号生成</h3>
      </div>
      <p className="rounded-lg border border-gray-700 bg-gray-700/30 p-4 text-sm text-gray-300">
        上传目标 PLC 的完整 ASC 和 IO-List。工具自动读取有注释且无删除线的 AI 点位，新增缺少的 PIW，核对已有 PIW，并在日志中列出差异。
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="space-y-2 text-sm text-gray-300">
          <span className="flex items-center gap-1.5"><FileText size={16} className="text-orange-400" />STEP7 符号表 ASC</span>
          <input type="file" accept=".asc" disabled={busy} onChange={(event) => void loadSource(event.target.files?.[0])}
            className="block w-full text-sm text-gray-300 file:mr-3 file:rounded file:border-0 file:bg-orange-500 file:px-3 file:py-2 file:text-white" />
        </label>
        <div className="space-y-2">
          <p className="text-sm text-gray-300">IO-List Excel</p>
          <Step7IOListPicker inputRef={ioRef} selection={selection} disabled={busy} hideLabel
            onWorkbookChange={setWorkbook}
            onSelectionChange={(value) => { setSelection(value); invalidate(); }} />
        </div>
        {(workbook || selection.error) && <button type="button" className="text-left text-xs text-gray-300" onClick={() => {
          if (ioRef.current) ioRef.current.value = '';
          setWorkbook(null);
          setSelection({ options: [], selectedIndex: -1 });
          invalidate();
        }}>清除 IO-List</button>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !source || !workbook || selection.loading || Boolean(selection.error) || selection.selectedIndex < 0}
          onClick={() => void generate()} className="rounded bg-orange-500 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? '正在处理…' : '生成全量符号表'}
        </button>
        {result?.bytes && <button type="button" onClick={() => {
          if (result.bytes) downloadFile(new Blob([result.bytes], { type: 'application/octet-stream' }), name.replace(/\.asc$/i, '') + '_PIW.ASC');
        }} className="inline-flex items-center gap-2 rounded bg-green-700 px-4 py-2 text-sm text-white">
          <Download size={16} />下载 ASC
        </button>}
      </div>
      {error && <p role="alert" className="max-h-64 overflow-auto whitespace-pre-wrap rounded border border-red-500/40 bg-red-900/20 p-3 text-sm text-red-200">{error}</p>}
      {result && (
        <section className="space-y-2 rounded border border-gray-700 bg-gray-800 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-medium">生成日志</h4>
            <button type="button" className="text-xs text-orange-300" onClick={() => {
              const plc = selection.options[selection.selectedIndex]?.label ?? '';
              const lines = [name, plc, summary ?? '', ...notices.flatMap(({ label, entries }) => ['', label + '（' + entries.length + '）', ...entries])];
              downloadFile(new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }), name.replace(/\.asc$/i, '') + '_PIW_日志.txt');
            }}>下载日志 TXT</button>
          </div>
          <p role="status" className={result.bytes ? 'text-sm text-green-200' : 'text-sm text-red-200'}>{summary}</p>
          {notices.map(({ label, entries, blocked }) => (
            <details key={label} open={blocked || undefined} className={blocked ? 'text-xs text-red-200' : 'text-xs text-amber-200'}>
              <summary className="cursor-pointer">{label}（{entries.length}）</summary>
              <ul className="max-h-60 list-disc space-y-1 overflow-auto py-2 pl-5">
                {entries.map((message, index) => <li key={index}>{message}</li>)}
              </ul>
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
