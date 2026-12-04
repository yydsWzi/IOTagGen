import { useRef } from 'react';
import { Upload, X, AlertCircle, CheckCircle } from 'lucide-react';
import { useSharedIO } from '../contexts/SharedIOContext';

export function IODetailImporter({ title = 'IO详情表导入', children }: {
  title?: string;
  children?: React.ReactNode;
}) {
  const { source, busy, error, importIO, clearIO } = useSharedIO();
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <section className="space-y-3 rounded-lg bg-gray-800 p-4 text-sm">
      <h3 className="text-lg font-bold text-white">{title}</h3>
      <p className="text-gray-400">与 IO新增、信号拉线表、PLC点位对照表和 HMI点表共享本次导入。</p>
      <input ref={fileInput} type="file" accept=".xlsx,.xls" className="hidden" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void importIO(file);
      }} />
      {source && (
        <div className="rounded bg-gray-700 p-3">
          <p className="flex items-center gap-2 break-all text-green-300">
            <CheckCircle className="shrink-0" size={16} />{source.file.name}
          </p>
          <p className="mt-1 text-gray-300">已解析 {source.details.length} 个 IO 点位，来自 {source.sheetNames.length} 个盘柜</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}
          className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-white hover:bg-blue-500 disabled:opacity-50">
          <Upload size={14} />{busy ? '解析中…' : source ? '更换共享 IO 表' : '点击选择IO表Excel文件'}
        </button>
        {source && <button type="button" disabled={busy} onClick={clearIO}
          className="inline-flex items-center gap-1 text-gray-400 hover:text-red-400 disabled:opacity-50">
          <X size={14} />清除共享 IO 表
        </button>}
      </div>
      {error && <p role="alert" className="flex gap-2 whitespace-pre-line rounded bg-red-900/40 p-2 text-red-300">
        <AlertCircle className="shrink-0" size={16} />{error}
      </p>}
      {children}
    </section>
  );
}
