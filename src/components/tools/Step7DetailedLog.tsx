import React, { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { createToolLog, openToolLog, type DetectorLogReference, type Step7LogCategory, type ToolLogCategory } from '../../lib/electronExport';

interface Step7DetailedLogProps {
  category: Step7LogCategory;
  toolName: string;
  logs: string[];
  error?: string;
}

export const Step7DetailedLog: React.FC<Step7DetailedLogProps> = ({ category, toolName, logs, error }) => {
  const [reference, setReference] = useState<DetectorLogReference | null>(null);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!logs.length && !error) {
      setReference(null);
      setSaveError('');
      return;
    }
    const timer = window.setTimeout(() => {
      const content = [
        `IOTagGen - STEP7 ${toolName}`,
        `执行时间：${new Date().toLocaleString()}`,
        `处理结果：${error ? '失败' : '完成'}`,
        ...(error ? [`错误信息：${error}`] : []),
        '',
        ...logs,
        '',
        '本日志记录工具输出的诊断信息；不包含导入的源码或工作簿完整内容。',
      ].join('\r\n');
      void createToolLog(category, content).then((next) => {
        setReference(next);
        setSaveError('');
      }).catch((caught: unknown) => {
        setSaveError(caught instanceof Error ? caught.message : '详细日志写入失败');
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [category, toolName, logs, error]);

  if (!logs.length && !error && !saveError) return null;
  return <DetailedLogLink category={category} reference={reference} saveError={saveError} />;
};

export function DetailedLogLink({ category, reference, saveError }: {
  category: ToolLogCategory;
  reference: DetectorLogReference | null;
  saveError: string;
}) {
  const [openError, setOpenError] = useState('');
  useEffect(() => {
    setOpenError('');
    return () => {
      if (reference?.browserUrl) URL.revokeObjectURL(reference.browserUrl);
    };
  }, [reference]);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded border border-gray-700 bg-gray-800 p-3 text-xs">
      {reference && <button onClick={() => {
        setOpenError('');
        void openToolLog(category, reference).catch((caught: unknown) => setOpenError(caught instanceof Error ? caught.message : '日志打开失败'));
      }} className="flex items-center gap-2 rounded bg-gray-700 px-3 py-2 text-white"><FileText size={15} />打开详细日志</button>}
      {reference && <span className="break-all text-gray-400">{reference.filePath || reference.fileName}</span>}
      {!reference && !saveError && <span className="text-gray-400">正在保存详细日志…</span>}
      {saveError && <span className="text-amber-300">详细日志：{saveError}</span>}
      {openError && <span className="text-amber-300">详细日志：{openError}</span>}
    </div>
  );
}
