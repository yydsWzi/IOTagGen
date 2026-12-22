import { useEffect, useRef, useState } from 'react';
import type { PowerCableSourceImport } from '../../export/tools/PowerLoadParser';

interface Props {
  source: PowerCableSourceImport;
  initial?: number;
  editing: boolean;
  onCancel: () => void;
  onConfirm: (column: number) => void;
}

export function PowerCableColumnDialog({ source, initial, editing, onCancel, onConfirm }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, setSelection] = useState(initial ?? source.suggestedColumn);
  const selected = source.columns.find(column => column.index === selection);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return <dialog ref={dialog} aria-labelledby="power-column-title" onCancel={event => {
    event.preventDefault();
    onCancel();
  }} className="m-auto max-h-[88vh] w-[min(540px,94vw)] rounded-xl bg-gray-900 p-0 text-sm text-gray-100 shadow-xl backdrop:bg-black/70">
    <div>
      <header className="space-y-2 p-5">
        <h2 id="power-column-title" className="text-lg font-semibold">确认线型来源列</h2>
        <p>请确保所有盘柜工作表的表头和列顺序一致。整份工作簿只使用同一列作为线型来源。</p>
      </header>
      <div className="space-y-3 px-5">
        <label className="block">
          <span className="mb-1.5 block font-medium">线型来源列</span>
          <select className="w-full rounded border border-gray-600 bg-gray-800 p-2"
            value={selected?.index ?? ''} onChange={event => {
              const value = event.target.value;
              setSelection(value === '' ? undefined : Number(value));
            }}>
            <option value="">请选择</option>
            {source.columns.map(({ index, letter, header }) => <option key={index} value={index}>
              {letter} · {header || '无表头'}{index === source.suggestedColumn ? '（推荐）' : ''}
            </option>)}
          </select>
        </label>
        {selected && <div className="break-words rounded bg-gray-800 p-2 text-gray-300">
          <span className="mr-2 font-medium">样例</span>{selected.examples.join('；') || '所选列暂无样例'}
        </div>}
        <p className="text-gray-400">旧表可手动选择备注列。所选列的空白单元格会保持为空。</p>
      </div>
      <footer className="flex justify-end gap-3 p-5">
        <button type="button" onClick={onCancel} className="rounded bg-gray-700 px-4 py-2">取消</button>
        <button type="button" disabled={!selected} onClick={() => selected && onConfirm(selected.index)}
          className="rounded bg-orange-600 px-4 py-2 disabled:opacity-40">{editing ? '应用线型列' : '确认列并导入'}</button>
      </footer>
    </div>
  </dialog>;
}
