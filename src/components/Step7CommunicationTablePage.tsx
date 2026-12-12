import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx-js-style';
import { AlertCircle, Download, FileSpreadsheet, Play } from 'lucide-react';
import { useSharedIO } from '../contexts/SharedIOContext';
import { useConfigStore } from '../store/configStore';
import { BusyInteractionGuard, waitForBusyGuardPaint } from './BusyInteractionGuard';
import { IODetailImporter } from './IODetailImporter';
import { getStep7IOAllowedSheets, getStep7IOPLCOptions, type Step7IOListSelection } from './tools/Step7IOListContext';
import {
  generateStep7CommunicationTable,
  getStep7CategoryLabel,
  getStep7TypeOptions,
  getStep7IODetailKey,
  isStep7OxygenDetectorCandidate,
  loadBuiltInStep7CommunicationTemplates,
  UnknownStep7DeviceTypeError,
  type Step7CommunicationTableType,
  type Step7CommunicationTemplates,
  type Step7CommunicationCategory,
  type UnknownStep7TypeMapping,
} from '../export/tools/Step7CommunicationTable';
import type { ImportedIODetail } from '../export/tools/IODetailParser';
import { preserveStep7CommunicationFormatting } from '../export/tools/Step7CommunicationRaw';
import { downloadFile } from '../lib/electronExport';

function safeFilePart(value: string): string {
  return value.trim().replace(/[\\/:*?"<>|]/g, '_') || 'PLC';
}

function normalizeFilePart(value: string): string {
  return safeFilePart(value)
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function findProjectMarker(value: string): { index: number; keyword: 'GMS' | 'GDS' } | undefined {
  const match = value.match(/(?:^|[_\s-])(GMS|GDS)(?=[_\s-]|\d|$)/i);
  if (!match || match.index === undefined) return undefined;
  const prefixLength = match[0].length - match[1].length;
  return { index: match.index + prefixLength, keyword: match[1].toUpperCase() as 'GMS' | 'GDS' };
}

function exportTimestamp(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function buildStep7CommunicationFileName(ioFileName: string, plcName: string, fallbackProjectName = 'STEP7', date = new Date()): string {
  const ioBaseName = ioFileName.replace(/\.[^.]+$/, '');
  const ioMarker = findProjectMarker(ioBaseName);
  const plcMarker = findProjectMarker(plcName);
  const keyword = plcMarker?.keyword || ioMarker?.keyword || 'GMS';
  const projectKeyword = normalizeFilePart(ioMarker ? ioBaseName.slice(0, ioMarker.index) : fallbackProjectName) || normalizeFilePart(fallbackProjectName) || 'STEP7';
  const plcSuffix = normalizeFilePart(plcMarker ? plcName.slice(plcMarker.index + plcMarker.keyword.length) : plcName);
  const plcPart = [keyword, plcSuffix].filter(Boolean).join('_');
  return `${[projectKeyword, plcPart, '通讯点表', exportTimestamp(date)].filter(Boolean).join('_')}.xlsx`;
}

export function Step7CommunicationTablePage() {
  const { source } = useSharedIO();
  const { configs, projectInfo, deviceTypes } = useConfigStore();
  const [templates, setTemplates] = useState<Step7CommunicationTemplates | null>(null);
  const [templateError, setTemplateError] = useState('');
  const [tableType, setTableType] = useState<Step7CommunicationTableType>('step7-400h');
  const [plcIndex, setPlcIndex] = useState(-1);
  const [unknownTypes, setUnknownTypes] = useState<string[]>([]);
  const [unknownMappings, setUnknownMappings] = useState<Record<string, UnknownStep7TypeMapping>>({});
  const [warnings, setWarnings] = useState<string[]>([]);
  const [statistics, setStatistics] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [oxygenCandidates, setOxygenCandidates] = useState<ImportedIODetail[]>([]);
  const [oxygenExcludedKeys, setOxygenExcludedKeys] = useState<Set<string>>(new Set());
  const [oxygenReviewOpen, setOxygenReviewOpen] = useState(false);
  const [oxygenReviewKey, setOxygenReviewKey] = useState('');

  const plcOptions = useMemo(() => {
    if (!source) return [];
    try {
      return getStep7IOPLCOptions(source.workbook);
    } catch (cause) {
      setTemplateError(cause instanceof Error ? cause.message : String(cause));
      return [];
    }
  }, [source]);

  useEffect(() => {
    let cancelled = false;
    setTemplateError('');
    void loadBuiltInStep7CommunicationTemplates()
      .then((loaded) => { if (!cancelled) setTemplates(loaded); })
      .catch((cause) => { if (!cancelled) setTemplateError(cause instanceof Error ? cause.message : String(cause)); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setPlcIndex(plcOptions.length === 1 ? 0 : -1);
    setUnknownTypes([]);
    setUnknownMappings({});
    setWarnings([]);
    setStatistics({});
    setError('');
    setOxygenCandidates([]);
    setOxygenExcludedKeys(new Set());
    setOxygenReviewOpen(false);
    setOxygenReviewKey('');
  }, [source, plcOptions.length]);

  const updateMapping = (rawType: string, value: UnknownStep7TypeMapping) => {
    setUnknownMappings((current) => ({ ...current, [rawType]: value }));
  };

  const generate = async (reviewApproved = false) => {
    if (busy) return;
    if (!source) return setError('请先导入共享 IO 表');
    if (!templates) return setError('通讯点表模板尚未加载完成');
    if (plcIndex < 0 || !plcOptions[plcIndex]) return setError('请选择要导出的 PLC');
    setBusy(true);
    setError('');
    await waitForBusyGuardPaint();
    try {
      const selection: Step7IOListSelection = { options: plcOptions, selectedIndex: plcIndex };
      if (plcOptions[plcIndex]?.plcType === 'ab') throw new Error('STEP7通讯点表仅支持西门子 PLC，当前选择的 PLC 为 AB，无法生成');
      const allowedSheets = getStep7IOAllowedSheets(source.workbook, selection);
      const ioDetails = source.details.filter((detail) => allowedSheets.has(detail.sheetName));
      const config = configs[plcIndex] || configs[0];
      if (!config) throw new Error('当前工程中没有可用的 PLC 配置');
      const candidates = ioDetails.filter(isStep7OxygenDetectorCandidate);
      const reviewKey = `${source.file.name}::${plcIndex}::${candidates.map(getStep7IODetailKey).join('|')}`;
      if (candidates.length > 0 && !reviewApproved && oxygenReviewKey !== reviewKey) {
        setOxygenCandidates(candidates);
        setOxygenExcludedKeys(new Set());
        setOxygenReviewKey(reviewKey);
        setOxygenReviewOpen(true);
        return;
      }
      const generated = generateStep7CommunicationTable(templates, {
        plc: config,
        tableType,
        ioDetails,
        deviceTypes,
        oxygenExcludedKeys: [...oxygenExcludedKeys],
        unknownMappings,
      });
      const outputName = buildStep7CommunicationFileName(
        source.file.name,
        config.plcModel || `PLC${plcIndex + 1}`,
        projectInfo?.projectName || 'STEP7',
      );
      if (templates.rawStep7 && templates.rawTia1500) {
        const rawOutput = await preserveStep7CommunicationFormatting(templates, generated.workbook, tableType);
        downloadFile(new Blob([rawOutput], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), outputName);
      } else {
        XLSX.writeFile(generated.workbook, outputName);
      }
      setUnknownTypes([]);
      setWarnings(generated.warnings);
      setStatistics(generated.statistics);
    } catch (cause) {
      if (cause instanceof UnknownStep7DeviceTypeError) {
        setUnknownTypes(cause.deviceTypes);
        setError('请先为未知设备类型选择通讯表归类，或选择跳过。');
      } else {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 p-6 text-white lg:p-8">
      <BusyInteractionGuard active={busy} />
      {oxygenReviewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="flex max-h-[85vh] w-full max-w-5xl flex-col rounded-lg border border-gray-600 bg-gray-900 shadow-2xl">
            <div className="border-b border-gray-700 p-5">
              <h3 className="text-lg font-semibold text-white">确认 O2 DET 识别结果</h3>
              <p className="mt-2 text-sm text-gray-300">按名称中的独立 O2 段识别到 {oxygenCandidates.length} 个候选设备。取消勾选的设备将归入普通 DET。</p>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-4">
              <table className="w-full border-collapse text-left text-xs text-gray-200">
                <thead className="sticky top-0 bg-gray-800 text-gray-300">
                  <tr><th className="border border-gray-700 px-3 py-2">O2</th><th className="border border-gray-700 px-3 py-2">Equipment ID</th><th className="border border-gray-700 px-3 py-2">TagName-SCADA</th><th className="border border-gray-700 px-3 py-2">来源</th></tr>
                </thead>
                <tbody>
                  {oxygenCandidates.map((detail) => {
                    const key = getStep7IODetailKey(detail);
                    const checked = !oxygenExcludedKeys.has(key);
                    return <tr key={key} className={checked ? '' : 'text-gray-500'}>
                      <td className="border border-gray-700 px-3 py-2 text-center"><input type="checkbox" checked={checked} onChange={() => setOxygenExcludedKeys((current) => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; })} /></td>
                      <td className="border border-gray-700 px-3 py-2">{detail.equipmentId}</td>
                      <td className="border border-gray-700 px-3 py-2">{detail.tagName}</td>
                      <td className="border border-gray-700 px-3 py-2">{detail.sheetName}｜第{detail.row}行</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-700 p-4">
              <span className="text-xs text-gray-400">保留 O2：{oxygenCandidates.length - oxygenExcludedKeys.size}，转入普通 DET：{oxygenExcludedKeys.size}</span>
              <div className="flex gap-3"><button type="button" onClick={() => { setOxygenReviewOpen(false); setOxygenReviewKey(''); }} className="rounded border border-gray-600 px-4 py-2 text-sm text-gray-200">取消导出</button><button type="button" onClick={() => { setOxygenReviewOpen(false); void generate(true); }} className="rounded bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600">确认并继续</button></div>
            </div>
          </div>
        </div>
      )}
      <div className="flex items-center gap-3">
        <FileSpreadsheet className="text-orange-400" size={24} />
        <div>
          <h2 className="text-2xl font-bold">STEP7通讯点表</h2>
          <p className="mt-1 text-sm text-gray-400">按选定 PLC 和模板类型复制基础 Sheet，并按设备类型配置、盘柜和 IO-List 顺序写入设备通讯点。</p>
        </div>
      </div>

      <IODetailImporter />

      <section className="rounded-lg border border-gray-700 bg-gray-800/60 p-4 space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <label className="space-y-1 text-sm text-gray-300">
            <span>PLC 类型模板</span>
            <select value={tableType} onChange={(event) => setTableType(event.target.value as Step7CommunicationTableType)} className="w-full rounded border border-gray-600 bg-gray-900 px-2 py-2 text-white">
              <option value="step7-400h">400H / STEP7</option>
              <option value="tia-1500h">1500H / TIA 博图</option>
            </select>
          </label>
          <label className="space-y-1 text-sm text-gray-300">
            <span>导出 PLC</span>
            <select value={plcIndex} onChange={(event) => setPlcIndex(Number(event.target.value))} className="w-full rounded border border-gray-600 bg-gray-900 px-2 py-2 text-white" disabled={!plcOptions.length}>
              <option value={-1}>请选择 PLC</option>
              {plcOptions.map((option, index) => <option key={`${option.label}-${index}`} value={index}>{option.label}</option>)}
            </select>
          </label>
          <div className="rounded border border-gray-700 bg-gray-900/60 p-3 text-xs text-gray-400">
            <p>模板状态：{templates ? <span className="text-green-300">已加载内置模板</span> : <span className="text-amber-300">加载中</span>}</p>
            <p className="mt-1">共享 IO：{source ? <span className="text-green-300">{source.file.name}</span> : <span>未导入</span>}</p>
          </div>
        </div>

        {unknownTypes.length > 0 && (
          <div className="space-y-3 rounded border border-amber-700/70 bg-amber-950/30 p-3">
            <p className="font-medium text-amber-200">未知设备类型归类</p>
            {unknownTypes.map((type) => (
              <label key={type} className="flex items-center gap-3 text-sm text-gray-200">
                <span className="min-w-32">{type}</span>
                <select value={unknownMappings[type] || ''} onChange={(event) => updateMapping(type, event.target.value as UnknownStep7TypeMapping)} className="flex-1 rounded border border-gray-600 bg-gray-900 px-2 py-1.5 text-white">
                  <option value="">请选择归类</option>
                  {getStep7TypeOptions().map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}

        <button type="button" onClick={() => void generate()} disabled={busy || !source || !templates || plcIndex < 0} className="inline-flex items-center gap-2 rounded bg-orange-500 px-4 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-gray-700 disabled:text-gray-500">
          <Play size={16} />{busy ? '生成中…' : '生成通讯点表'}
        </button>
        {error && <p role="alert" className="flex gap-2 whitespace-pre-line rounded bg-red-900/40 p-3 text-sm text-red-300"><AlertCircle size={16} className="shrink-0" />{error}</p>}
        {templateError && <p role="alert" className="flex gap-2 whitespace-pre-line rounded bg-red-900/40 p-3 text-sm text-red-300"><AlertCircle size={16} className="shrink-0" />{templateError}</p>}
        {Object.keys(statistics).length > 0 && <div className="rounded border border-gray-700 bg-gray-900/50 p-3 text-xs text-gray-300"><p className="mb-2 font-medium text-green-300">已生成并下载</p><div className="flex flex-wrap gap-2">{Object.entries(statistics).map(([category, count]) => <span key={category} className="rounded bg-gray-700 px-2 py-1">{getStep7CategoryLabel(category as Step7CommunicationCategory)}：{count}</span>)}</div></div>}
        {warnings.length > 0 && <div className="space-y-1 rounded border border-amber-700/50 bg-amber-950/20 p-3 text-xs text-amber-200">{warnings.map((warning) => <p key={warning}>{warning}</p>)}</div>}
      </section>
    </div>
  );
}
