import { useEffect, useRef, useState } from 'react';
import { Download, Expand, FileSpreadsheet, Minimize2, Trash2, Upload } from 'lucide-react';
import type { PowerPanelSheet } from '../../types/powerCable';
import { parsePowerLoadFile } from '../../export/tools/PowerLoadParser';
import { createPowerListHtml } from '../../export/tools/PowerListHtmlExporter';
import { downloadFile } from '../../lib/electronExport';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../BusyInteractionGuard';

export const InTouchPowerListTool = () => {
  const inputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [panels, setPanels] = useState<PowerPanelSheet[]>([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [htmlSource, setHtmlSource] = useState('');
  const [previewMode, setPreviewMode] = useState<'preview' | 'source'>('preview');

  useEffect(() => {
    const onFullscreenChange = () => setFullscreen(document.fullscreenElement === previewRef.current);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    await waitForBusyGuardPaint();
    try {
      const result = await parsePowerLoadFile(file);
      const validPanels = result.sheets.filter((panel) => panel.rows.length > 0);
      if (validPanels.length === 0) throw new Error('没有识别到负载明细表。请确认表格包含 Name、设备等负载表头。');
      for (const panel of validPanels) {
        if (!panel.meta.panelName.trim()) throw new Error(`工作表「${panel.meta.panelName}」缺少 Power Panel Name`);
      }
      setPanels(validPanels);
      setFileName(file.name);
      setHtmlSource(createPowerListHtml(validPanels));
      setPreviewMode('preview');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '负载表读取失败');
      setPanels([]);
      setHtmlSource('');
      setFileName('');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    setError('');
    await waitForBusyGuardPaint();
    try {
      downloadFile(new Blob([htmlSource], { type: 'text/html;charset=utf-8' }), 'PowerLists.html');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'HTML 文件生成失败');
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    setPanels([]);
    setHtmlSource('');
    setFileName('');
    setError('');
    setPreviewMode('preview');
    if (inputRef.current) inputRef.current.value = '';
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await previewRef.current?.requestFullscreen();
    } catch {
      setError('当前浏览器不支持预览全屏');
    }
  };

  return (
    <div className="space-y-4 text-white">
      <BusyInteractionGuard active={busy} />
      <div>
        <h2 className="text-lg font-semibold">电力负载 HTML</h2>
        <p className="mt-1 text-sm text-gray-400">导入电力负载表后可切换 HTML 预览或源码。源码支持手动修改，切回预览即时生效，下载时使用当前源码；源表 K 列“设备”的删除线会同步显示为整行删除线。</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-700 bg-gray-800 p-3">
        <input ref={inputRef} type="file" accept=".xlsx,.xls" onChange={(event) => void handleImport(event)} className="hidden" />
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="inline-flex items-center gap-2 rounded-md bg-orange-500 px-3 py-2 text-sm font-medium text-white hover:bg-orange-400 disabled:opacity-50"><Upload size={15} />导入负载表</button>
        <button type="button" onClick={() => void handleExport()} disabled={busy || !htmlSource} className="inline-flex items-center gap-2 rounded-md border border-green-500/60 px-3 py-2 text-sm text-green-200 hover:bg-green-500/10 disabled:cursor-not-allowed disabled:opacity-40"><Download size={15} />下载 PowerLists.html</button>
        <button type="button" onClick={clear} disabled={busy || panels.length === 0} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm text-gray-400 hover:bg-gray-700 hover:text-red-300 disabled:opacity-40"><Trash2 size={14} />清除</button>
        <span className="inline-flex items-center gap-1.5 text-xs text-gray-400"><FileSpreadsheet size={14} />{fileName || '尚未导入文件'}</span>
        {panels.length > 0 && <span className="ml-auto text-xs text-gray-300">已识别 {panels.length} 个盘柜</span>}
      </div>
      {error && <div role="alert" className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}

      <section className="overflow-hidden rounded-lg border border-gray-700 bg-gray-800">
        <div ref={previewRef} className={`flex flex-col bg-gray-800 ${fullscreen ? 'h-screen p-2' : ''}`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-gray-700 px-3 py-2">
          <button type="button" onClick={() => setPreviewMode('preview')} disabled={!htmlSource} className={`rounded-md px-2.5 py-1.5 text-xs ${previewMode === 'preview' ? 'bg-orange-500 text-white' : 'text-gray-300 hover:bg-gray-700'} disabled:opacity-40`}>HTML预览</button>
          <button type="button" onClick={() => setPreviewMode('source')} disabled={!htmlSource} className={`rounded-md px-2.5 py-1.5 text-xs ${previewMode === 'source' ? 'bg-orange-500 text-white' : 'text-gray-300 hover:bg-gray-700'} disabled:opacity-40`}>HTML源码</button>
          <span className="text-xs text-gray-500">{previewMode === 'source' ? '编辑源码后切回预览即可查看效果' : panels.length ? `共 ${panels.length} 个盘柜，可在预览内切换` : '导入负载表后显示最终 HTML 效果'}</span>
          <button type="button" onClick={() => void toggleFullscreen()} disabled={!htmlSource} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-gray-600 px-2.5 py-1.5 text-xs text-gray-300 hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-40">
            {fullscreen ? <Minimize2 size={14} /> : <Expand size={14} />}{fullscreen ? '退出全屏' : '全屏预览'}
          </button>
        </div>
        <div className={`${fullscreen ? 'min-h-0 flex-1' : 'h-[680px]'}`}>
          {htmlSource ? (previewMode === 'source'
            ? <textarea aria-label="HTML源码编辑器" spellCheck={false} value={htmlSource} onChange={(event) => setHtmlSource(event.target.value)} className="h-full w-full resize-none bg-[#111827] p-4 font-mono text-xs leading-5 text-gray-100 outline-none" />
            : <iframe title="电力负载 HTML 预览" srcDoc={htmlSource} sandbox="allow-scripts" className="h-full w-full border-0 bg-white" />)
            : <div className="flex h-full items-center justify-center text-sm text-gray-500">导入 Excel 后，可在此预览或编辑 HTML 源码。</div>}
        </div>
        </div>
      </section>
    </div>
  );
};
