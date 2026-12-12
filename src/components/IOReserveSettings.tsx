import { useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { HotTable, type HotTableClass } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import 'handsontable/styles/handsontable.min.css';
import type { WorkBook } from 'xlsx-js-style';
import type { PLCConfig } from '../types';
import { useSharedIO } from '../contexts/SharedIOContext';
import { checkIOReserve, reserveTypes, type ReserveLimits } from '../export/tools/IOReserve';
import { createToolLog, type DetectorLogReference } from '../lib/electronExport';
import { DetailedLogLink } from './tools/Step7DetailedLog';

registerAllModules();

const headers = [
  ['盘柜', ...reserveTypes.map(type => ({ label: type, colspan: 2 }))],
  ['', ...reserveTypes.flatMap(() => ['警告 (%)', '中止 (%)'])],
];

function parsePercentage(value: unknown) {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  return /^\d+(?:\.\d+)?\s*[%％]?$/.test(text) ? Number(text.replace(/[%％]$/, '')) : NaN;
}

function LimitInputs({ value, onChange }: { value: ReserveLimits; onChange: (limits: ReserveLimits) => void }) {
  return <div className="flex flex-wrap gap-3">
    {(['warning', 'stop'] as const).map(key => <label key={key} className="flex items-center gap-2">
      {key === 'warning' ? '警告' : '中止'}
      <input type="number" min={0} max={100} step="any" required value={Number.isNaN(value[key]) ? '' : value[key]}
        onChange={event => onChange({ ...value, [key]: event.currentTarget.valueAsNumber })}
        className="w-20 rounded border border-gray-600 bg-gray-800 px-2 py-1 text-white" />%
    </label>)}
  </div>;
}

export function IOReserveSettings({ configs }: { configs: PLCConfig[] }) {
  const { reserveSettings, setReserveSettings } = useSharedIO();
  const [draft, setDraft] = useState<{ defaults: ReserveLimits; cabinets: { id: string; name: string }[];
    rows: (string | number | null)[][] } | null>(null);
  const grid = useRef<HotTableClass>(null);
  const gridViewport = useRef<HTMLDivElement>(null);
  const [maximized, setMaximized] = useState(false);
  const [error, setError] = useState('');
  const compactHeight = draft ? Math.min(380, 76 + draft.rows.length * 27) : 0;
  useLayoutEffect(() => {
    const viewport = gridViewport.current;
    const table = grid.current?.hotInstance;
    if (!viewport || !table) return;
    // Measure the independent viewport, so the grid cannot size its own parent.
    const resize = () => {
      const height = viewport.clientHeight;
      if (height > 0 && table.getSettings().height !== height) table.updateSettings({ height });
      table.refreshDimensions();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [maximized, compactHeight]);

  const open = () => {
    const cabinets = configs.flatMap(config => config.cabinets.filter(cabinet => !cabinet.isCPUOnly));
    const rows = cabinets.map(cabinet => [cabinet.name, ...reserveTypes.flatMap(type => {
      const limits = reserveSettings.overrides[cabinet.id]?.[type];
      return [limits?.warning ?? null, limits?.stop ?? null];
    })]);
    setDraft({ defaults: reserveSettings.defaults, cabinets, rows });
    setMaximized(false);
    setError('');
  };
  return <div className="rounded border border-gray-600 p-3 text-sm text-gray-200">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span>点数预留 · 默认警告 {reserveSettings.defaults.warning}% / 中止 {reserveSettings.defaults.stop}%</span>
      <button type="button" className="rounded bg-gray-700 px-3 py-1 hover:bg-gray-600"
        onClick={open}>详细设置</button>
    </div>
    {draft && <div className={`fixed inset-0 z-50 flex items-center justify-center bg-black/60 ${maximized ? 'p-2' : 'p-4'}`}>
      <form role="dialog" aria-modal="true" aria-label="点数预留设置"
        className={`w-full rounded-lg bg-gray-800 p-5 ${maximized
          ? 'flex h-full min-h-0 flex-col gap-3 overflow-auto'
          : 'max-h-[90vh] max-w-6xl space-y-4 overflow-auto'}`}
        onKeyDown={event => { if (event.key === 'Escape') setDraft(null); }}
        onSubmit={event => {
          event.preventDefault();
          const valid = (warning: number, stop: number) =>
            Number.isFinite(warning) && Number.isFinite(stop) && stop >= 0 && warning <= 100 && stop <= warning;
          if (!valid(draft.defaults.warning, draft.defaults.stop)) {
            setError('全局默认值须在 0–100% 之间，中止值不得高于警告值。');
            return;
          }
          const rows = grid.current?.hotInstance?.getSourceData() ?? draft.rows;
          const overrides = { ...reserveSettings.overrides };
          for (const [row, cabinet] of draft.cabinets.entries()) {
            const types: typeof overrides[string] = {};
            for (const [index, type] of reserveTypes.entries()) {
              const warning = parsePercentage(rows[row]?.[1 + index * 2]);
              const stop = parsePercentage(rows[row]?.[2 + index * 2]);
              if (warning === undefined && stop === undefined) continue;
              if (!valid(warning, stop)) {
                setError(`第 ${row + 1} 行 · ${cabinet.name} · ${type}：请填写成对的 0–100% 阈值，中止值不得高于警告值。`);
                return;
              }
              types[type] = { warning, stop };
            }
            overrides[cabinet.id] = types;
          }
          setReserveSettings({ defaults: draft.defaults, overrides });
          setDraft(null);
        }}>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold text-white">点数预留设置</h3>
          <button type="button" aria-pressed={maximized}
            className="flex items-center gap-1.5 rounded bg-gray-700 px-3 py-1.5 hover:bg-gray-600"
            onClick={() => setMaximized(value => !value)}>
            {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {maximized ? '还原' : '最大化'}
          </button>
        </div>
        <p>剩余比例小于或等于阈值时触发，优先判定中止。</p>
        <fieldset className="shrink-0 rounded border border-gray-600 p-3">
          <legend className="px-1">全局默认</legend>
          <LimitInputs value={draft.defaults} onChange={defaults => setDraft({ ...draft, defaults })} />
        </fieldset>
        <p className="text-gray-300">支持从 Excel 复制或粘贴矩形区域。每类点位的两格都留空时，沿用全局默认。</p>
        {draft.rows.length ? <div className={`relative overflow-hidden rounded border border-gray-600 ${maximized ? 'min-h-32 flex-1' : ''}`}
          style={maximized ? undefined : { height: compactHeight }}>
          <div ref={gridViewport} className="absolute inset-0">
          <HotTable ref={grid} data={draft.rows} nestedHeaders={headers}
            width="100%"
            rowHeaders fixedColumnsStart={1} stretchH="all"
            colWidths={[230, ...reserveTypes.flatMap(() => [92, 92])]}
            cells={(_row, column) => column === 0 ? { readOnly: true } : { className: 'htCenter' }}
            copyPaste undo manualColumnResize maxRows={draft.rows.length} maxCols={headers[1].length}
            beforePaste={(data, ranges) => {
              const { startRow, startCol } = ranges[0];
              if (startCol === 0 || startRow + data.length > draft.rows.length
                || data.some(row => startCol + row.length > headers[1].length)) {
                setError('请从阈值单元格开始粘贴，粘贴区域须在当前表格范围内。');
                return false;
              }
              setError('');
            }}
            className="[&_td]:text-gray-900 [&_th]:text-gray-900"
            licenseKey="non-commercial-and-evaluation" />
          </div>
        </div> : <p className="text-gray-400">当前没有可单独设置的 IO 盘柜。</p>}
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <div className="flex shrink-0 justify-end gap-2">
          <button type="button" autoFocus onClick={() => setDraft(null)} className="rounded bg-gray-700 px-4 py-2">取消</button>
          <button type="submit" className="rounded bg-orange-600 px-4 py-2 text-white">保存</button>
        </div>
      </form>
    </div>}
  </div>;
}

export function useIOReserveCheck() {
  const { reserveSettings } = useSharedIO();
  const [report, setReport] = useState<ReturnType<typeof checkIOReserve> | null>(null);
  const [log, setLog] = useState<DetectorLogReference | null>(null);
  const [logError, setLogError] = useState('');
  const clear = () => { setReport(null); setLog(null); setLogError(''); };
  const check = async (workbook: WorkBook, configs: PLCConfig[]) => {
    const result = checkIOReserve(workbook, configs, reserveSettings);
    if (!result.errors.length && !result.warnings.length) return true;
    setReport(result);
    try {
      setLog(await createToolLog('io-reserve', [
        'IO 点数预留校验', new Date().toLocaleString(),
        ...result.errors.map(line => '中止：' + line),
        ...result.warnings.map(line => '警告：' + line),
      ].join('\r\n')));
    } catch (error) {
      setLogError(error instanceof Error ? error.message : String(error));
    }
    return !result.errors.length;
  };
  const notice = report && <div role="status" className="space-y-2 rounded bg-gray-700 p-3">
    {report.errors.length > 0 && <p className="font-semibold text-red-300">已中止导出，请检查点位容量或预留设置。</p>}
    {report.errors.map(line => <p key={line} className="text-red-300">{line}</p>)}
    {report.warnings.map(line => <p key={line} className="text-amber-300">{line}</p>)}
    <DetailedLogLink category="io-reserve" reference={log} saveError={logError} />
  </div>;
  return { clear, check, notice };
}
