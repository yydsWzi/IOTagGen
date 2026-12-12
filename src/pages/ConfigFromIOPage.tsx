import { useRef, useEffect, useState } from 'react';
import { Download, CheckCircle, AlertTriangle, Info, Layers, Settings, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { DeviceInfoImporter } from '../components/DeviceInfoImporter';
import { DeviceTypeConfigPanel } from '../components/DeviceTypeConfig';
import { ModuleConfigGenerator } from '../export';
import type { ImportedDevice } from '../export';
import { parseProjectNameFromFileName } from '../export/tools/IOSheetParser';
import { useConfigStore } from '../store/configStore';
import { useIOAddContext } from '../contexts/IOAddContext';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../components/BusyInteractionGuard';
import { useSessionPanelActive } from '../components/SessionPanel';
import { useSharedIO } from '../contexts/SharedIOContext';
import { IODetailImporter } from '../components/IODetailImporter';
import { IOReserveSettings, useIOReserveCheck } from '../components/IOReserveSettings';

export const ConfigFromIOPage = () => {
  const { config, configs, deviceTypes, projectInfo, loadConfigs, setProjectInfoName } = useConfigStore();
  const [isGenerating, setIsGenerating] = useState(false);
  const reserve = useIOReserveCheck();
  const [validationExpanded, setValidationExpanded] = useState(true);
  const [previewExpanded, setPreviewExpanded] = useState(true);
  const { source } = useSharedIO();
  const active = useSessionPanelActive();
  const [failedSource, setFailedSource] = useState<{ file: File; message: string } | null>(null);
  const {
    baseIOSheet,
    occupiedMap,
    existingData,
    validation,
    pointUsage: parsedPointUsage,
    allCabinetNames,
    parsedConfig,
    importedDevices,
    preview,
    moduleGenerated: parsedModuleGenerated,
    isParsing,
    setParsing,
    setParseResult,
    setImportedDevices,
    setPreview,
    setModuleGenerated,
    clearAll,
  } = useIOAddContext();
  const sourceParsed = Boolean(source && source.file === baseIOSheet);
  const pointUsage = sourceParsed ? parsedPointUsage : null;
  const moduleGenerated = sourceParsed && parsedModuleGenerated;
  const generatorRef = useRef(new ModuleConfigGenerator(config, deviceTypes, configs, parsedConfig));

  useEffect(() => {
    generatorRef.current = new ModuleConfigGenerator(config, deviceTypes, configs, parsedConfig);
  }, [config, configs, deviceTypes, parsedConfig]);

  // 当旧表统计或设备列表变化时，重新计算模块配置预览（未生成前）
  useEffect(() => {
    if (!pointUsage || moduleGenerated) {
      setPreview(null);
      return;
    }
    const plan = generatorRef.current.buildPlansForAllPLCs(
      pointUsage,
      existingData || {},
      [],
      allCabinetNames
    );
    setPreview(plan.preview);
  }, [pointUsage, existingData, allCabinetNames, moduleGenerated, setPreview]);

  const handleDevicesImported = (devices: ImportedDevice[]) => {
    setImportedDevices(devices);
  };

  useEffect(() => {
    if (!source) {
      if (baseIOSheet) clearAll();
      setFailedSource(null);
      return;
    }
    if (!active || baseIOSheet === source.file || failedSource?.file === source.file) return;
    let cancelled = false;
    const parse = async () => {
      setParsing(true);
      await waitForBusyGuardPaint();
      if (cancelled) return;
      try {
        const result = generatorRef.current.parseOldIOSheet(source.workbook, source.file.name);
        setParseResult(result, source.file);
        if (generatorRef.current.isParsedConfigsEquivalentToCurrent()) {
          setModuleGenerated(true);
          setPreview(null);
        }
        const projectName = parseProjectNameFromFileName(source.file.name);
        if (projectName) setProjectInfoName(projectName);
      } catch (cause) {
        setFailedSource({ file: source.file, message: cause instanceof Error ? cause.message : String(cause) });
      } finally {
        setParsing(false);
      }
    };
    void parse();
    return () => {
      cancelled = true;
      setParsing(false);
    };
  }, [active, source, baseIOSheet, failedSource, clearAll, setParsing, setParseResult, setModuleGenerated, setPreview, setProjectInfoName]);

  const handleGenerateModuleConfig = async () => {
    if (!sourceParsed || !pointUsage) {
      alert('请先导入旧IO表');
      return;
    }

    setIsGenerating(true);
    await waitForBusyGuardPaint();
    try {
      const plan = generatorRef.current.buildPlansForAllPLCs(
        pointUsage,
        existingData || {},
        [],
        allCabinetNames
      );

      loadConfigs(plan.configs, true);
      setPreview(plan.preview);
      setModuleGenerated(true);
      alert(`模块配置已生成并写入 ${plan.configs.length} 套 PLC 配置，请切换到「模块配置」页面逐套检查。`);
    } catch (error) {
      console.error('生成模块配置失败:', error);
      alert('生成模块配置失败，请检查日志');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExportIO = async () => {
    if (isParsing || isGenerating) return;
    if (!sourceParsed || !pointUsage) {
      alert('请先导入旧IO表');
      return;
    }
    if (!moduleGenerated) {
      alert('请先生成模块配置并检查无误后再导出IO表');
      return;
    }

    setIsGenerating(true);
    reserve.clear();
    try {
      await waitForBusyGuardPaint();
      const workbook = generatorRef.current.generateWorkbook(
        configs,
        importedDevices,
        pointUsage,
        occupiedMap || {},
        existingData || {}
      );

      if (!await reserve.check(workbook, configs)) return;
      generatorRef.current.exportWorkbook(workbook, projectInfo?.projectName || 'PLC');
    } catch (error) {
      console.error('导出IO表失败:', error);
      const message = error instanceof Error ? error.message : '未知错误';
      alert(`导出IO表失败：\n${message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  // 监听页眉"导出Excel"按钮的事件
  const handleExportIORef = useRef(handleExportIO);
  handleExportIORef.current = handleExportIO;

  useEffect(() => {
    const handler = () => {
      handleExportIORef.current();
    };
    window.addEventListener('io-add-export-request', handler);
    return () => window.removeEventListener('io-add-export-request', handler);
  }, []);

  return (
    <div className="p-4 h-full overflow-auto">
      <BusyInteractionGuard active={isParsing || isGenerating} />
      <div className="mb-4 flex items-center gap-2">
        <Layers className="w-5 h-5 text-orange-500" />
        <h2 className="text-white font-bold text-lg">IO新增</h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 左侧：设备类型配置 */}
        <div className="space-y-4">
          <DeviceTypeConfigPanel />
        </div>

        {/* 右侧：导入旧IO表、新增设备导入、生成/导出 */}
        <div className="space-y-4">
          <IODetailImporter title="导入旧IO表">
            <p className="text-gray-400">IO新增会读取共享表中的全部 PLC 配置、通讯协议和点位占用。</p>
            {failedSource?.file === source?.file && failedSource && (
              <p role="alert" className="whitespace-pre-line rounded bg-red-900/40 p-2 text-red-300">{failedSource.message}</p>
            )}
            {sourceParsed && (
              <div className="rounded bg-gray-700 p-3">

                  {validation && (
                    <div className="mt-2">
                      <button type="button" onClick={() => setValidationExpanded((expanded) => !expanded)} aria-expanded={validationExpanded} className="w-full flex items-center justify-between text-left text-xs text-gray-300 hover:text-white transition-colors">
                        <span>
                          匹配盘柜: {validation.details.matchedCabinets.join(', ') || '无'}
                          {validation.errors.length > 0 && <span className="ml-2 text-red-400">错误 {validation.errors.length}</span>}
                          {validation.warnings.length > 0 && <span className="ml-2 text-yellow-400">警告 {validation.warnings.length}</span>}
                        </span>
                        {validationExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      {validationExpanded && <div className="space-y-2 mt-2">
                      <div className="text-xs text-gray-400">
                        匹配盘柜: {validation.details.matchedCabinets.join(', ') || '无'}
                        {validation.details.totalOccupiedDI > 0 && (
                          <span className="ml-3">
                            已占用 DI:{validation.details.totalOccupiedDI} DO:{validation.details.totalOccupiedDO}
                            AI:{validation.details.totalOccupiedAI} AO:{validation.details.totalOccupiedAO}
                          </span>
                        )}
                      </div>

                      {validation.errors.map((err, i) => (
                        <div key={i} className="flex items-start gap-1 text-xs text-red-400">
                          <AlertTriangle className="w-3 h-3 mt-0.5 flex-shrink-0" />
                          <span>{err}</span>
                        </div>
                      ))}

                      {validation.warnings.map((w, i) => (
                        <div key={i} className="flex items-start gap-1 text-xs text-yellow-400">
                          <Info className="w-3 h-3 mt-0.5 flex-shrink-0" />
                          <span>{w}</span>
                        </div>
                      ))}
                      </div>}
                    </div>
                  )}

                  {pointUsage && Object.keys(pointUsage).length > 0 && (
                    <div className="mt-3 pt-3 border-t border-gray-600 grid grid-cols-4 gap-2">
                      {(['DI', 'DO', 'AI', 'AO'] as const).map((type) => {
                        const totalOccupied = Object.values(pointUsage).reduce(
                          (sum, cabinet) => sum + cabinet[type].occupied,
                          0
                        );
                        return (
                          <div key={type} className="bg-gray-800 rounded px-2 py-1.5 text-center">
                            <div className="text-xs text-gray-500">{type} 已用</div>
                            <div className="text-sm font-bold text-yellow-400">{totalOccupied}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
              </div>
            )}

              {sourceParsed && preview && preview.length > 0 && !moduleGenerated && (
                <div className="bg-gray-800 rounded-lg p-3 border border-gray-700">
                  <button type="button" onClick={() => setPreviewExpanded((expanded) => !expanded)} aria-expanded={previewExpanded} className="w-full text-left text-white font-bold text-sm flex items-center justify-between mb-2 hover:text-gray-200 transition-colors">
                    <span className="text-green-500">●</span>
                    预计生成模块配置
                    {previewExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {previewExpanded && <div className="space-y-3">
                    {preview.map((item) => (
                      <div key={item.cabinetName} className="bg-gray-700 rounded-lg p-3">
                        <h4 className="text-white font-bold text-sm mb-2">{item.cabinetName}</h4>
                        <div className="grid grid-cols-4 gap-2">
                          {(['DI', 'DO', 'AI', 'AO'] as const).map((type) => {
                            const data = item[type];
                            return (
                              <div key={type} className="bg-gray-800 rounded p-2 text-center">
                                <div className="text-xs text-gray-500 mb-1">{type}</div>
                                <div className="text-xs space-y-0.5">
                                  <div className="flex justify-between text-gray-400">
                                    <span>已用:</span>
                                    <span className="text-white">{data.occupied}</span>
                                  </div>
                                  <div className="flex justify-between text-gray-400">
                                    <span>新增:</span>
                                    <span className="text-white">{data.required}</span>
                                  </div>
                                  <div className="flex justify-between text-gray-400">
                                    <span>模块:</span>
                                    <span className="text-green-400 font-medium">{data.modules}</span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>}

                  <button
                    onClick={handleGenerateModuleConfig}
                    disabled={!pointUsage || isGenerating}
                    className="mt-3 w-full flex items-center justify-center gap-2 py-2 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-600 disabled:text-gray-400 text-white rounded-lg font-bold transition-colors"
                  >
                    <Settings className="w-4 h-4" />
                    {isGenerating ? '生成中...' : '生成模块配置'}
                  </button>
                </div>
              )}
          </IODetailImporter>

          {moduleGenerated ? (
            <DeviceInfoImporter
              onDevicesImported={handleDevicesImported}
              oldSheetCabinets={allCabinetNames.length > 0 ? allCabinetNames : undefined}
              occupiedSlots={occupiedMap || undefined}
              configs={configs}
            />
          ) : (
            <div className="bg-gray-800 rounded-lg p-4 text-sm text-gray-400">
              请先生成并检查模块配置，再导入新增设备点位。
            </div>
          )}

          <div className="bg-gray-800 rounded-lg p-4">
            <h3 className="text-white font-bold text-lg flex items-center gap-2 mb-4">
              <span className="text-orange-500">●</span>
              生成模块配置与IO表
            </h3>

            <div className="space-y-3 text-sm">
              <div className="text-gray-400">
                <p className="mb-2">流程说明：</p>
                <ol className="space-y-1 list-decimal list-inside text-gray-300">
                  <li>导入旧IO表并确认全部PLC和点位统计正确</li>
                  <li>按旧表中的PLC集合生成整套模块配置</li>
                  <li>切换到「模块配置」页面逐套检查或调整配置</li>
                  <li>返回本页导入新增设备，并在全部PLC中检查空余点位</li>
                  <li>确认无误后另存导出包含全部PLC的IO表</li>
                </ol>
              </div>

              {importedDevices.length > 0 && (
                <div className="p-3 bg-green-900/30 rounded-lg">
                  <h4 className="text-green-400 font-bold mb-2">已导入新增设备</h4>
                  <p className="text-gray-300 text-sm">共 {importedDevices.length} 台设备</p>
                </div>
              )}

              {moduleGenerated && (
                <div className="p-3 bg-blue-900/30 rounded-lg flex items-start gap-2">
                  <CheckCircle className="w-4 h-4 text-blue-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-blue-400 font-bold">模块配置已生成</p>
                    <p className="text-gray-300 text-xs mt-1">
                      已写入全部 PLC 配置。请切换到「模块配置」页面逐套检查，确认无误后再导出IO表。
                    </p>
                  </div>
                </div>
              )}

              <div className="pt-2 space-y-2">
                <IOReserveSettings configs={configs} />
                {reserve.notice}
                {!moduleGenerated ? (
                  <button
                    onClick={handleGenerateModuleConfig}
                    disabled={!pointUsage || isGenerating}
                    className="w-full flex items-center justify-center gap-2 py-3 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-600 disabled:text-gray-400 text-white rounded-lg font-bold transition-colors"
                  >
                    <Settings className="w-5 h-5" />
                    {isGenerating ? '生成中...' : '生成模块配置'}
                  </button>
                ) : (
                  <button
                    onClick={handleExportIO}
                    disabled={isGenerating}
                    className="w-full flex items-center justify-center gap-2 py-3 bg-green-500 hover:bg-green-600 text-white rounded-lg font-bold transition-colors"
                  >
                    <Download className="w-5 h-5" />
                    导出IO表
                  </button>
                )}

                {!pointUsage && (
                  <p className="text-gray-500 text-xs text-center">
                    请先导入旧IO表
                  </p>
                )}

                {pointUsage && !moduleGenerated && (
                  <p className="text-gray-500 text-xs text-center">
                    生成模块配置后，请到「模块配置」页面检查，再返回导出IO表
                  </p>
                )}

                {moduleGenerated && (
                  <button
                    onClick={() => {
                      const event = new CustomEvent('navigate-tab', { detail: { tab: 'config' } });
                      window.dispatchEvent(event);
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-sm transition-colors"
                  >
                    <ArrowRight className="w-4 h-4" />
                    前往模块配置页面检查
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
