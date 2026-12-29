/**
 * 信号拉线表页面
 * 左侧设备接线配置，右侧导入 IO 详情表并查看统计
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Download, Settings2, Upload } from 'lucide-react';
import type * as XLSX from 'xlsx-js-style';
import { WiringDeviceConfigPanel } from '../components/WiringDeviceConfig';
import type { WiringSettings } from '../components/WiringDeviceConfig';
import { IODetailImporter } from '../components/IODetailImporter';
import { useSharedIO } from '../contexts/SharedIOContext';
import { useConfigStore } from '../store/configStore';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../components/BusyInteractionGuard';
import { DetailedLogLink } from '../components/tools/Step7DetailedLog';
import { planSignalCables, type RemarkCables } from '../export/tools/SignalCablePlan';
import { RemarkCableDialog, type RemarkCableRequest } from '../components/RemarkCableDialog';
import { buildSignalSample, buildSignalWorkbooks, getSignalCableFilename, readSignalSample, writeSignalWorkbook } from '../export/tools/SignalCableWorkbook';
import { readDetectorPanelTable, type DetectorPanelTable } from '../export/tools/DetectorPanelTable';
import { createToolLog, downloadFile, isElectron, showSaveDialog, writeFile, type DetectorLogReference } from '../lib/electronExport';
import { TerminalBlockTemplateDialog } from '../components/signalCable/TerminalBlockTemplateDialog';
import { createTerminalMapping, createTerminalNumberLookup, readTerminalMapping, terminalMappingStorageKey, type TerminalMappingConfig } from '../components/signalCable/terminalMapping';

type SignalPlan = ReturnType<typeof planSignalCables>;
type SignalReport = Pick<SignalPlan, 'issues' | 'warnings' | 'conflicts'>;

export const SignalTablePage: React.FC = () => {
  const deviceTypes = useConfigStore(state => state.deviceTypes);
  const activeConfig = useConfigStore(state => state.config);
  const { source } = useSharedIO();
  const importedDetails = source?.details ?? [];
  const [isGenerating, setIsGenerating] = useState(false);
  const [settings, setSettings] = useState<WiringSettings | null>(null);
  const [confirmed, setConfirmed] = useState<RemarkCables>(new Map());
  const [review, setReview] = useState<RemarkCableRequest | null>(null);
  const pending = useRef<RemarkCableRequest | null>(null);
  const [sample, setSample] = useState<{ name: string; workbook: XLSX.WorkBook } | null>(null);
  const [detectorPanel, setDetectorPanel] = useState<{ name: string; table: DetectorPanelTable } | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [report, setReport] = useState<SignalReport | null>(null);
  const [log, setLog] = useState<DetectorLogReference | null>(null);
  const [logError, setLogError] = useState('');
  const [result, setResult] = useState('');
  const [terminalTemplatesOpen, setTerminalTemplatesOpen] = useState(false);
  const [terminalMapping, setTerminalMapping] = useState(() => {
    try {
      const saved = localStorage.getItem(terminalMappingStorageKey);
      if (saved) return readTerminalMapping(saved);
    } catch { /* Leave an unreadable entry intact until the user saves a new configuration. */ }
    return createTerminalMapping();
  });
  const sampleInput = useRef<HTMLInputElement>(null);
  const detectorPanelInput = useRef<HTMLInputElement>(null);
  const wiringPanel = useRef<HTMLDivElement>(null);
  const detOptions = Object.entries(settings?.options ?? {}).find(([name]) => name.trim().toUpperCase() === 'DET')?.[1];
  const showDetectorPanelImport = detOptions?.useDetectorPanel || detOptions?.separateCrackerPower;
  const { diModuleSize, doModuleSize, aiModuleSize, aoModuleSize } = activeConfig;
  const terminalTemplatePointCounts = useMemo(() => ({
    DI: diModuleSize, DO: doModuleSize, AI: aiModuleSize, AO: aoModuleSize,
  }), [diModuleSize, doModuleSize, aiModuleSize, aoModuleSize]);
  const terminalNumber = useMemo(() => createTerminalNumberLookup(terminalMapping, terminalTemplatePointCounts, source?.terminalStationOffsets),
    [terminalMapping, terminalTemplatePointCounts, source]);
  const saveTerminalMapping = (next: TerminalMappingConfig) => {
    setTerminalMapping(next);
    try {
      localStorage.setItem(terminalMappingStorageKey, JSON.stringify(next));
      return true;
    } catch { return false; }
  };

  useEffect(() => {
    setSample(null);
  }, [detectorPanel, skipped]);

  useEffect(() => {
    setConfirmed(new Map());
    setSample(null);
    return () => pending.current?.finish(null);
  }, [source, settings, deviceTypes]);

  useEffect(() => {
    setSkipped(new Set());
    setSample(null);
    setReport(null);
    setLog(null);
    setLogError('');
    setResult('');
  }, [source]);

  const preparePlan = async (edit = false) => {
    if (!settings) throw new Error('接线配置尚未加载。');
    const invalid = wiringPanel.current?.querySelector('[data-invalid-signal-cable]');
    if (invalid) throw new Error(`${invalid.getAttribute('aria-label')}格式有误，请修正后再导出。`);
    const planWith = (cables: RemarkCables) =>
      planSignalCables(importedDetails, deviceTypes, settings, skipped, detectorPanel?.table, cables);
    const plan = planWith(confirmed);
    const groups = [...plan.remarkGroups.values()];
    if (!groups.length || (!edit && groups.every(group => confirmed.has(group.key)))) return plan;
    const cables = await new Promise<RemarkCables | null>(resolve => {
      const request: RemarkCableRequest = { groups, confirmed, finish: result => {
        pending.current = null;
        setReview(null);
        resolve(result);
      } };
      pending.current = request;
      setReview(request);
    });
    if (!cables) return null;
    setConfirmed(cables);
    if (edit) setSample(null);
    await waitForBusyGuardPaint();
    return planWith(cables);
  };

  const run = async (operation: string, sampleName: string | undefined, task: (recordPlan: (plan: SignalPlan) => void) => Promise<string>) => {
    if (isGenerating) return;
    setIsGenerating(true);
    setLog(null);
    setLogError('');
    setReport(null);
    const timestamp = new Date();
    let details: SignalReport = { issues: [], warnings: [], conflicts: [] };
    let passed: number | undefined;
    let remarkLines: string[] = [];
    let outcome: string;
    try {
      await waitForBusyGuardPaint();
      outcome = await task(({ issues, warnings, conflicts, devices, remarkGroups }) => {
        details = { issues, warnings, conflicts };
        passed = devices.length;
        const lines = new Map(devices.map(device => [device.remarkKey, device.cable]));
        remarkLines = [...remarkGroups.values()].map(group =>
          `[备注线型] ${group.effective.name} · ${group.remark} · ${lines.get(group.key) ?? '未通过'} · ${group.ids.join('、')}`);
      });
    } catch (error) {
      outcome = '失败';
      const message = error instanceof Error ? error.message : String(error);
      details.issues = [...details.issues, { type: operation, entries: [{ id: '', sources: [], message }] }];
    }
    setResult(`${operation} · ${outcome}`);
    setReport(details);
    try {
      const content = [
        'IOTagGen - 信号拉线表',
        `执行时间：${timestamp.toLocaleString()}`,
        `操作：${operation}`,
        `处理结果：${outcome}`,
        `IO-List：${source?.file.name ?? '未导入'}`,
        ...(showDetectorPanelImport ? [`侦测器面板详细表：${detectorPanel?.name ?? '未导入'}`] : []),
        ...(sampleName ? [`修订样表：${sampleName}`] : []),
        `导入点位：${importedDetails.length} · 通过的拉线组：${passed ?? '未校验'}`,
        `异常：${details.issues.reduce((total, group) => total + group.entries.length, 0)} 项 · 跨盘柜：${details.conflicts.length} 台 · 警告：${details.warnings.length} 项`,
        ...details.issues.flatMap(({ type, entries }) => [
          '', `[异常] ${type}（${entries.length} 项）`,
          ...entries.flatMap(({ id, message, sources }) => [id ? `${id}　${message}` : message, ...sources.map(row => `  ${row}`)]),
        ]),
        ...details.conflicts.flatMap(({ id, sources }) => ['', `[跨盘柜] ${id}`, ...sources.map(row => `  ${row}`)]),
        ...details.warnings.map(warning => `[警告] ${warning}`),
        ...remarkLines,
      ].join('\r\n');
      setLog(await createToolLog('signal-cable', content));
    } catch (error) {
      setLogError(error instanceof Error ? error.message : '详细日志写入失败');
    } finally {
      setIsGenerating(false);
    }
  };

  const generate = (final: boolean) => run(final ? '导出信号拉线表' : '导出设备样表', final ? sample?.name : undefined, async recordPlan => {
    if (!source || !settings || !importedDetails.length) throw new Error('请先导入 IO 详情表。');
    if (final && !sample) throw new Error('请先导入修订样表。');
    const plan = await preparePlan();
    if (!plan) return '已取消备注线型配置';
    recordPlan(plan);
    const { devices, issues, conflicts } = plan;
    if (issues.length || conflicts.length) return '校验未通过';
    if (!devices.length) throw new Error('没有可导出的有效设备。');
    const workbook = final && sample ? buildSignalWorkbooks(devices, sample.workbook, detectorPanel?.table, terminalNumber)
      : buildSignalSample(devices, detectorPanel?.table, terminalNumber);
    const filename = final ? getSignalCableFilename(source.file.name)
      : `信号拉线样表_${new Date().toLocaleDateString('sv-SE')}.xlsx`;
    if (!isElectron()) {
      const data = await writeSignalWorkbook(workbook);
      downloadFile(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
      return `已发起下载 ${filename}`;
    }
    const path = await showSaveDialog({ title: final ? '导出信号拉线表' : '导出信号拉线样表',
      defaultPath: filename, filters: [{ name: 'Excel 文件', extensions: ['xlsx'] }] });
    if (!path) return '已取消保存';
    if (!await writeFile(path, new Uint8Array(await writeSignalWorkbook(workbook)))) {
      throw new Error('信号拉线工作簿写入失败。');
    }
    return `已保存 ${filename}`;
  });

  const exportRef = useRef(generate);
  exportRef.current = generate;
  const hasSample = sample !== null;
  useEffect(() => {
    const handler = () => { void exportRef.current(hasSample); };
    window.addEventListener('signal-table-export-request', handler);
    return () => window.removeEventListener('signal-table-export-request', handler);
  }, [hasSample]);

  const activeDetails = importedDetails.filter(point => !point.cancelled && point.equipmentType.trim().toUpperCase() !== 'PANEL');
  const hasImportData = importedDetails.length > 0;
  const uniqueCabinets = [...new Set(activeDetails.map(d => d.cabinetName))];
  const uniqueDevices = [...new Set(importedDetails.map(d => d.equipmentType).filter(Boolean))];
  const diCount = activeDetails.filter(d => d.ioType === 'DI').length;
  const doCount = activeDetails.filter(d => d.ioType === 'DO').length;
  const aiCount = activeDetails.filter(d => d.ioType === 'AI').length;
  const aoCount = activeDetails.filter(d => d.ioType === 'AO').length;
  const button = 'flex items-center justify-center gap-2 rounded bg-gray-700 px-3 py-2 text-white hover:bg-gray-600 disabled:opacity-50';

  return (
    <div className="p-4 h-full overflow-auto">
      <BusyInteractionGuard active={isGenerating && !review} />
      {review && <RemarkCableDialog {...review} />}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><FileSpreadsheet className="w-5 h-5 text-orange-500" /><h2 className="text-white font-bold text-lg">信号拉线表</h2></div>
        <button type="button" className={button} onClick={() => setTerminalTemplatesOpen(true)}>
          <Settings2 size={16} />IO 端子对照表
        </button>
      </div>
      <TerminalBlockTemplateDialog
        open={terminalTemplatesOpen}
        onClose={() => setTerminalTemplatesOpen(false)}
        modulePointCounts={terminalTemplatePointCounts}
        config={terminalMapping}
        onConfigChange={saveTerminalMapping}
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* 左侧：设备接线配置 */}
        <div className="min-w-0" ref={wiringPanel}>
          <WiringDeviceConfigPanel importedTypes={uniqueDevices} onSettingsChange={setSettings} />
        </div>

        {/* 右侧：导入IO详情表 + 生成 */}
        <div className="min-w-0 space-y-4">
          <IODetailImporter />

          <div className="bg-gray-800 rounded-lg p-4">
            <h3 className="text-white font-bold text-lg flex items-center gap-2 mb-4">
              <span className="text-orange-500">●</span>
              信号拉线表配置
            </h3>

            <div className="space-y-3 text-sm">
              <div className="text-gray-400">
                <p>导入 IO 表，导出并修订分组样表，再导入样表生成成品。</p>
              </div>

              {hasImportData && (
                <div className="p-3 bg-green-900/30 rounded-lg">
                  <h4 className="text-green-400 font-bold mb-2">已导入IO详情</h4>
                  <p className="text-gray-300 text-sm">
                    共 {activeDetails.length} 个有效点位，{uniqueCabinets.length} 个盘柜
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 bg-blue-900 text-blue-300 rounded">DI</span>
                      <span className="text-gray-300">{diCount} 点</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 bg-green-900 text-green-300 rounded">DO</span>
                      <span className="text-gray-300">{doCount} 点</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 bg-purple-900 text-purple-300 rounded">AI</span>
                      <span className="text-gray-300">{aiCount} 点</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 bg-yellow-900 text-yellow-300 rounded">AO</span>
                      <span className="text-gray-300">{aoCount} 点</span>
                    </div>
                  </div>
                  {uniqueDevices.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {uniqueDevices.slice(0, 8).map((type) => (
                        <span
                          key={type}
                          className="px-2 py-0.5 bg-green-800 text-green-300 rounded text-xs"
                        >
                          {type}
                        </span>
                      ))}
                      {uniqueDevices.length > 8 && (
                        <span className="px-2 py-0.5 bg-gray-700 text-gray-400 rounded text-xs">
                          +{uniqueDevices.length - 8}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-2">
                {showDetectorPanelImport && <>
                  <button className={button} disabled={isGenerating} onClick={() => detectorPanelInput.current?.click()}>
                    <Upload size={16} />导入侦测器面板详细表{!detOptions?.useDetectorPanel && '（可选）'}
                  </button>
                  <input ref={detectorPanelInput} type="file" accept=".xlsx" className="hidden" onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (!file) return;
                    void run('导入侦测器面板详细表', undefined, async () => {
                      setDetectorPanel({ name: file.name, table: readDetectorPanelTable(await file.arrayBuffer()) });
                      return `已载入 ${file.name}`;
                    });
                  }} />
                  {detectorPanel && <p className="break-all text-green-300">已载入 {detectorPanel.name}</p>}
                </>}
                {confirmed.size > 0 && <button className={button} disabled={isGenerating} onClick={() => {
                  void run('修改备注设备线型', undefined, async recordPlan => {
                    const plan = await preparePlan(true);
                    if (!plan) return '已取消';
                    recordPlan(plan);
                    return plan.issues.length || plan.conflicts.length ? '校验未通过' : '已确认，请重新导出设备样表';
                  });
                }}>修改备注设备线型（{confirmed.size} 组）</button>}
                <button className={button} disabled={!hasImportData || !settings || isGenerating} onClick={() => void generate(false)}>
                  <Download size={16} />导出设备样表
                </button>
                <button className={button} disabled={!hasImportData || isGenerating} onClick={() => sampleInput.current?.click()}>
                  <Upload size={16} />导入修订样表
                </button>
                <input ref={sampleInput} type="file" accept=".xlsx" className="hidden" onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (!file) return;
                  setSample(null);
                  void run('导入修订样表', file.name, async recordPlan => {
                    if (!settings) throw new Error('接线配置尚未加载。');
                    const workbook = readSignalSample(await file.arrayBuffer());
                    const plan = await preparePlan();
                    if (!plan) return '已取消备注线型配置';
                    recordPlan(plan);
                    const { devices, issues, conflicts } = plan;
                    if (issues.length || conflicts.length) return '校验未通过';
                    buildSignalWorkbooks(devices, workbook, detectorPanel?.table, terminalNumber);
                    setSample({ name: file.name, workbook });
                    return '样表校验通过';
                  });
                }} />
                {sample && <p className="break-all text-green-300">已载入 {sample.name}</p>}
                <button className={`${button} bg-orange-600 hover:bg-orange-500`} disabled={!sample || isGenerating}
                  onClick={() => void generate(true)}>
                  <Download size={16} />导出信号拉线表
                </button>
              </div>
              {report && <>
                <h4 className="text-xs font-semibold text-gray-400">处理日志</h4>
                <p className="text-xs text-gray-300" role="status">{result}</p>
                <DetailedLogLink category="signal-cable" reference={log} saveError={logError} />
              </>}
              {report && <div className="max-h-80 space-y-2 overflow-auto text-xs" aria-live="polite">
                {report.issues.map(({ type, entries }) => <details className="break-words rounded bg-red-900/50 p-2 text-red-200" key={type}>
                  <summary className="cursor-pointer font-medium">{type} · {entries.length} 项需单独处理</summary>
                  <ul className="mt-2 space-y-2">
                    {entries.map(({ id, message, sources }, index) => <li key={index}>
                      <p>{id && <strong>{id}　</strong>}{message}</p>
                      {sources.length > 0 && <p className="text-red-200/80">{sources.join('、')}</p>}
                    </li>)}
                  </ul>
                </details>)}
                {report.conflicts.map(conflict => <div key={conflict.key} className="rounded bg-red-900/50 p-2 text-red-200">
                  <p>{conflict.id} 跨盘柜，请确认走线。</p>
                  <ul>{conflict.sources.map(item => <li key={item}>{item}</li>)}</ul>
                  <button className={`${button} mt-2`} onClick={() => {
                    setSkipped(previous => new Set([...previous, conflict.key]));
                    setReport(previous => previous && { ...previous, conflicts: previous.conflicts.filter(item => item.key !== conflict.key) });
                  }}>跳过此设备</button>
                </div>)}
                {skipped.size > 0 && <button className={button} onClick={() => setSkipped(new Set())}>恢复全部跳过设备</button>}
                {report.warnings.map((warning, index) => <p className="break-words rounded bg-amber-900/50 p-2 text-amber-200" key={index}>{warning}</p>)}
              </div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
