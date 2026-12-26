import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HotTable, type HotTableClass } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import { Download, Maximize2, Minimize2, Upload, X } from 'lucide-react';
import '../../lib/handsontableZhCN';
import 'handsontable/styles/handsontable.min.css';
import { readTerminalMapping, terminalKinds, terminalRows, updateTerminalMapping, type TerminalKind, type TerminalMappingConfig, type TerminalPointCounts } from './terminalMapping';

registerAllModules();

const buttonClass = 'inline-flex items-center justify-center gap-1 rounded bg-gray-700 px-3 py-2 text-sm text-white hover:bg-gray-600';
const groupDividerClass = 'terminal-mapping-group-end';

export const TerminalBlockTemplateDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  modulePointCounts: TerminalPointCounts;
  config: TerminalMappingConfig;
  onConfigChange: (config: TerminalMappingConfig) => boolean;
}> = ({ open, onClose, modulePointCounts, config, onConfigChange }) => {
  const [kind, setKind] = useState<TerminalKind>('DI');
  const [status, setStatus] = useState('');
  const [maximized, setMaximized] = useState(false);
  const [gridHeight, setGridHeight] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const grid = useRef<HotTableClass>(null);
  const gridViewport = useRef<HTMLDivElement>(null);
  const pointCount = modulePointCounts[kind];
  const rows = useMemo(() => terminalRows(config, kind, pointCount), [config, kind, pointCount]);
  const tableData = useMemo(() => rows.map(row => [row.io, row.tb]), [rows]);
  const compactHeight = Math.min(400, rows.length * 24 + 32);
  const endsPointGroup = (row: number) => row >= 0 && row + 1 < rows.length && rows[row].point !== rows[row + 1].point;

  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!open) {
      if (dialog.current?.open) dialog.current.close();
      setMaximized(false);
    }
  }, [open]);

  useLayoutEffect(() => {
    const viewport = gridViewport.current;
    if (!open || !viewport) return;
    // The grid is sized by the available viewport, independently of its contents.
    const resize = () => {
      const height = viewport.clientHeight;
      if (height > 0) setGridHeight(height);
      grid.current?.hotInstance?.refreshDimensions();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [open, kind, pointCount]);

  const save = (next: typeof config, message = '') => {
    setStatus(onConfigChange(next) ? message : '本地存储失败，请导出配置文件备份。');
  };

  const exportConfig = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'IO端子对照配置.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  return <dialog ref={dialog} aria-labelledby="terminal-mapping-title" onClose={onClose}
    onCancel={event => {
      if (maximized) {
        event.preventDefault();
        setMaximized(false);
      }
    }}
    className={`fixed m-0 overflow-hidden bg-gray-900 p-0 text-gray-200 shadow-2xl backdrop:bg-black/70 ${maximized
      ? 'inset-0 h-[100dvh] max-h-none w-full max-w-none border-0'
      : 'left-1/2 top-1/2 max-h-[92vh] w-[min(96vw,760px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gray-600'}`}>
    <div className={`flex flex-col ${maximized ? 'h-full' : 'max-h-[92vh]'}`}>
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-gray-700 px-5 py-4">
        <div>
          <h2 id="terminal-mapping-title" className="text-lg font-bold text-white">IO 端子对照表</h2>
          <p className="mt-1 text-xs text-gray-400">按当前 PLC 的单模块点数展示示例</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className={buttonClass} onClick={() => setMaximized(value => !value)}>
            {maximized ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
            {maximized ? '还原' : '全屏'}
          </button>
          <button type="button" className={buttonClass} aria-label="关闭 IO 端子对照表" onClick={onClose}><X size={16} /></button>
        </div>
      </header>
      <div className="shrink-0 space-y-3 px-5 pt-4">
        <nav className="flex flex-wrap gap-2" aria-label="IO 类型">
          {terminalKinds.map(item => <button type="button" key={item} aria-pressed={item === kind}
            className={`${buttonClass} ${item === kind ? '!bg-blue-700' : ''}`}
            onClick={() => { setKind(item); setStatus(''); }}>{item} · {modulePointCounts[item]} 点</button>)}
        </nav>
        <p className="text-sm text-gray-300">双击或直接键入可编辑单元格。提交后，该列从修改处继续编号。同一点的 IO 接线标签共用一个基号。</p>
        <p className="text-xs text-gray-400">DI、DO 每点两行，AI、AO 每点依次列出 24V、+、-、0V。拉线表按类型和起点接线标签匹配 TB 编号。DO 直连底座时留空。</p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-5 py-3">
        {open && (pointCount > 0 ? <div role="group" aria-label={`${kind} 端子对照`}
          className={`terminal-mapping-grid relative min-h-0 overflow-hidden rounded border border-gray-600 bg-white ${maximized ? 'flex-1' : ''}`}
          style={maximized ? undefined : { height: compactHeight }}>
          <div ref={gridViewport} className="absolute inset-0">
          <HotTable key={kind} ref={grid}
            data={tableData}
            colHeaders={['IO 接线标签', 'TB 端子编号']}
            rowHeaders
            cells={row => ({ className: endsPointGroup(row) ? groupDividerClass : '' })}
            afterGetRowHeader={(row, header) => header.classList.toggle(groupDividerClass, endsPointGroup(row))}
            width="100%"
            height={gridHeight || compactHeight}
            maxRows={rows.length}
            maxCols={2}
            stretchH="all"
            manualColumnResize
            copyPaste
            fillHandle={false}
            undo={false}
            language="zh-CN"
            licenseKey="non-commercial-and-evaluation"
            className="[&_td]:font-mono [&_td]:!text-gray-900 [&_th]:!bg-gray-200 [&_th]:!text-gray-900"
            beforeChange={(changes, source) => {
              if (!changes || source === 'loadData' || source === 'updateData') return;
              let next = config;
              // Apply a pasted range from top to bottom before regenerating both columns.
              for (const [rowIndex, prop, , value] of [...changes].sort((a, b) => a[0] - b[0])) {
                const row = rows[rowIndex];
                if (!row || (prop !== 0 && prop !== 1)) return false;
                const column = prop === 0 ? 'io' : 'tb';
                const updated = updateTerminalMapping(next, kind, column, column === 'io' ? row.point : rowIndex, String(value ?? ''), row.contact);
                if (!updated) {
                  const example = rows[0][column];
                  setStatus(`第 ${rowIndex + 1} 行${column === 'io' ? '请输入含点位序号的 IO 接线标签' : '请输入含端子序号的 TB 编号'}，例如 ${example}。`);
                  return false;
                }
                next = updated;
              }
              if (next !== config) save(next);
              else setStatus('');
              return false;
            }}
          />
          </div>
        </div> : <p className="py-6 text-center text-sm text-gray-400">当前 PLC 配置未设置该模块点数。</p>)}
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-gray-700 px-5 py-3">
        <button type="button" className={buttonClass} onClick={exportConfig}><Download size={15} />导出配置</button>
        <button type="button" className={buttonClass} onClick={() => fileInput.current?.click()}><Upload size={15} />导入配置</button>
        <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          void file.text().then(raw => save(readTerminalMapping(raw), '配置已导入。'))
            .catch(error => setStatus(error instanceof Error ? error.message : '配置文件读取失败。'));
        }} />
        {status && <p role="status" className="text-xs text-amber-300">{status}</p>}
      </footer>
    </div>
  </dialog>;
};
