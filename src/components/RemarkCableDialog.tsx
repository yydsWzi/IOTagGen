import { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { RemarkCableGroup, RemarkCables } from '../export/tools/SignalCablePlan';
import {
  calculateSignalCable, formatSignalCable, parseSignalCable, type SignalCableSegment,
} from '../export/tools/SignalCableSizing';

export interface RemarkCableRequest {
  groups: RemarkCableGroup[];
  confirmed: RemarkCables;
  finish: (result: RemarkCables | null) => void;
}

const counts = ({ di, do: output, ai, ao }: RemarkCableGroup['sizing']) => [di, output, ai, ao].join(' / ');

export function RemarkCableDialog({ groups, confirmed, finish }: RemarkCableRequest) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(() => groups.map(() => groups.length === 1));
  const [drafts, setDrafts] = useState(() => groups.map(({ key, inherited, sizing }) => {
    const cable = confirmed.get(key) ?? inherited.usedCable;
    return { value: cable ? formatSignalCable(cable) : sizing.wireType, checked: confirmed.has(key) };
  }));
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const accepted = new Map<string, SignalCableSegment[]>();
  const rows = groups.map(({ key, remark, ids, effective, inherited, original, sizing }, index) => {
    const { value, checked } = drafts[index];
    const cable = parseSignalCable(value);
    const error = !cable ? '请输入有效线型，多根线缆之间用空格、+、空格分隔。'
      : effective.name === 'LAU' && cable.length !== 1 ? 'LAU 五行模板需要一根电缆。'
      : calculateSignalCable(effective, { ...inherited, usedCable: cable }).cableError;
    if (checked && cable && !error) accepted.set(key, cable);
    const update = (value: string, checked = false) => setDrafts(previous =>
      previous.map((draft, i) => i === index ? { value, checked } : draft));
    const title = `${effective.name} · ${remark}`;
    const open = expanded[index];
    return <section key={key} className={`rounded-lg border bg-gray-800 ${error ? 'border-red-400' : 'border-gray-600'}`}>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-3 px-3 py-2">
        <button type="button" aria-expanded={open} aria-controls={`remark-details-${index}`} title={title}
          className="flex min-w-0 items-center gap-1 text-left font-semibold text-orange-300 hover:text-orange-200"
          onClick={() => setExpanded(previous => previous.map((state, i) => i === index ? !state : state))}>
          <ChevronRight aria-hidden="true" size={16} className={`shrink-0 ${open ? 'rotate-90' : ''}`} />
          <span className={open ? 'break-all' : 'truncate'}>{title}</span>
        </button>
        <input aria-label={title + ' 使用线型'} aria-invalid={!!error} value={value} title={error || value}
          className="min-w-0 rounded border border-gray-500 bg-gray-900 px-2 py-1.5 aria-invalid:border-red-400"
          onChange={event => update(event.target.value)} />
        <label className="flex items-center gap-2 whitespace-nowrap" title={error || title}>
          <input type="checkbox" disabled={!!error} checked={checked && !error}
            onChange={event => update(value, event.target.checked)} />确认本组
        </label>
      </div>
      <div id={`remark-details-${index}`} hidden={!open} className="space-y-2 border-t border-gray-700 p-3">
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <details className="text-gray-300">
          <summary className="cursor-pointer">{ids.length} 台 · 设备编号：{ids[0]}{ids.length > 1 ? ' 等（展开查看）' : ''}</summary>
          <p className="mt-1 break-all">{ids.join('、')}</p>
        </details>
        <p>DI / DO / AI / AO　{counts(original)} → {counts(sizing)}　·　至少 {sizing.minimum} 芯</p>
        <div className="flex flex-wrap items-center gap-2 text-gray-300">
          <span>原线型：{inherited.usedCable ? formatSignalCable(inherited.usedCable) : original.wireType || '自动'}</span>
          <span>建议：{sizing.wireType}</span>
          <button type="button" className="rounded bg-gray-600 px-3 py-1.5 hover:bg-gray-500"
            onClick={() => update(sizing.wireType)}>采用建议</button>
        </div>
      </div>
    </section>;
  });
  return <dialog ref={dialog} aria-labelledby="remark-cable-title" onCancel={event => {
    event.preventDefault();
    finish(null);
  }} className="m-auto w-[min(880px,94vw)] rounded-xl bg-gray-900 p-0 text-sm text-gray-100 shadow-xl backdrop:bg-black/70">
    <div className="flex max-h-[88vh] flex-col">
      <header className="space-y-2 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="remark-cable-title" className="mr-auto text-lg font-bold">确认备注设备线型</h2>
          <button type="button" className="text-orange-300 disabled:text-gray-500" disabled={expanded.every(Boolean)}
            onClick={() => setExpanded(groups.map(() => true))}>全部展开</button>
          <button type="button" className="text-orange-300 disabled:text-gray-500" disabled={!expanded.some(Boolean)}
            onClick={() => setExpanded(groups.map(() => false))}>全部折叠</button>
        </div>
        <p>以下设备的点位与原配置不同。已继承原接线设置，自动线型按实际点位重算。修改仅影响本次 IO 表中的对应组。</p>
        <p className="text-gray-400">点击备注查看明细和红框原因。可手填多根线缆，例如 KVVR 16*1 + KVVR 16*1。</p>
      </header>
      <div className="min-h-0 space-y-1.5 overflow-y-auto px-5">{rows}</div>
      <footer className="flex items-center gap-3 p-5">
        <span className="mr-auto">已确认 {accepted.size} / {groups.length} 组</span>
        <button type="button" className="rounded bg-gray-700 px-4 py-2" onClick={() => finish(null)}>取消</button>
        <button type="button" className="rounded bg-orange-600 px-4 py-2 disabled:opacity-40"
          disabled={accepted.size !== groups.length} onClick={() => finish(accepted)}>确认并继续</button>
      </footer>
    </div>
  </dialog>;
}
