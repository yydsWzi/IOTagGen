import { FileSpreadsheet, Download } from 'lucide-react';
import { DeviceTypeConfigPanel } from '../components/DeviceTypeConfig';
import { DeviceInfoImporter } from '../components/DeviceInfoImporter';
import { useConfigStore } from '../store/configStore';
import { generateWorkbooksWithDeviceData, exportWorkbook, DeviceInfoImporter as DeviceImporter } from '../export';
import type { ImportedDevice } from '../export';
import { useState, useRef, useEffect } from 'react';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../components/BusyInteractionGuard';
import { IOReserveSettings, useIOReserveCheck } from '../components/IOReserveSettings';

export const IOTablePage = () => {
  const { configs, deviceTypes, projectInfo } = useConfigStore();
  const [importedDevices, setImportedDevices] = useState<ImportedDevice[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const reserve = useIOReserveCheck();

  const handleDevicesImported = (devices: ImportedDevice[]) => {
    setImportedDevices(devices);
  };

  const handleGenerateIOTable = async () => {
    if (isGenerating) return;
    if (!configs.some((config) =>
      config.cabinets.some((cabinet) => !cabinet.isCPUOnly && cabinet.stations.length > 0)
    )) {
      alert('请先配置模块（添加盘柜和站点）');
      return;
    }

    setIsGenerating(true);
    reserve.clear();

    try {
      await waitForBusyGuardPaint();
      let workbook;

      if (importedDevices.length > 0) {
        const importer = new DeviceImporter(configs, deviceTypes);

        const overflowResult = importer.checkOverflow(importedDevices);
        if (!overflowResult.success) {
          const errorMessages = overflowResult.overflowErrors.map(e =>
            `${e.cabinetName}: ${e.errors.map(err => `${err.type} 超出 ${err.exceeded} 点`).join(', ')}`
          ).join('\n');
          alert(`点位容量不足，请先配置模块：\n${errorMessages}`);
          return;
        }

        const allocations = importer.allocatePoints(importedDevices);
        workbook = generateWorkbooksWithDeviceData(configs, allocations, deviceTypes);
      } else {
        workbook = generateWorkbooksWithDeviceData(configs, [], deviceTypes);
      }
      if (!await reserve.check(workbook, configs)) return;

      const now = new Date();
      const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
      const filename = `${projectInfo?.projectName || 'PLC'}-IO_List_${dateStr}.xlsx`;
      exportWorkbook(workbook, filename);
    } catch (error) {
      console.error('生成IO表失败:', error);
      alert(error instanceof Error ? `生成IO表失败：${error.message}` : '生成IO表失败，请检查日志');
    } finally {
      setIsGenerating(false);
    }
  };

  // 监听页眉"导出Excel"按钮的事件
  const handleGenerateIOTableRef = useRef(handleGenerateIOTable);
  handleGenerateIOTableRef.current = handleGenerateIOTable;

  useEffect(() => {
    const handler = () => {
      handleGenerateIOTableRef.current();
    };
    window.addEventListener('io-table-export-request', handler);
    return () => window.removeEventListener('io-table-export-request', handler);
  }, []);

  const hasValidConfig = configs.some((config) =>
    config.cabinets.some((cabinet) => !cabinet.isCPUOnly && cabinet.stations.length > 0)
  );

  return (
    <div className="p-4 h-full overflow-auto">
      <BusyInteractionGuard active={isGenerating} />
      <div className="mb-4 flex items-center gap-2">
        <FileSpreadsheet className="w-5 h-5 text-orange-500" />
        <h2 className="text-white font-bold text-lg">IO详情表</h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div>
          <DeviceTypeConfigPanel />
        </div>

        <div className="space-y-4">
          <DeviceInfoImporter
            onDevicesImported={handleDevicesImported}
            configs={configs}
          />

          <div className="bg-gray-800 rounded-lg p-4">
            <h3 className="text-white font-bold text-lg flex items-center gap-2 mb-4">
              <span className="text-orange-500">●</span>
              IO表参数配置
            </h3>

            <div className="space-y-3 text-sm">
              <div className="text-gray-400">
                <p className="mb-2">设备类型配置完成后，可生成IO详情表</p>
                <p className="mb-2">将根据设备类型点数配置自动计算总点数</p>
                <p>导出的Excel将包含全部已配置 PLC 的完整IO点位列表</p>
              </div>

              {importedDevices.length > 0 && (
                <div className="p-3 bg-green-900/30 rounded-lg">
                  <h4 className="text-green-400 font-bold mb-2">已导入设备信息</h4>
                  <p className="text-gray-300 text-sm">
                    共 {importedDevices.length} 台设备
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {importedDevices.slice(0, 5).map((device) => (
                      <span
                        key={device.id}
                        className="px-2 py-0.5 bg-green-800 text-green-300 rounded text-xs"
                      >
                        {device.name}
                      </span>
                    ))}
                    {importedDevices.length > 5 && (
                      <span className="px-2 py-0.5 bg-gray-700 text-gray-400 rounded text-xs">
                        +{importedDevices.length - 5}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="mt-6 p-3 bg-gray-700 rounded">
                <h4 className="text-white font-bold mb-2">功能说明</h4>
                <ul className="text-gray-300 space-y-1 list-disc list-inside">
                  <li>配置每种设备类型需要的IO点数</li>
                  <li>支持从Excel导入设备信息</li>
                  <li>按盘柜进行点位容量预计算和溢出检测</li>
                  <li>生成包含设备信息的完整IO表Excel</li>
                </ul>
              </div>

              <div className="mt-6 space-y-2">
                <IOReserveSettings configs={configs} />
                {reserve.notice}
                <button
                  onClick={handleGenerateIOTable}
                  disabled={!hasValidConfig || isGenerating}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-600 disabled:text-gray-400 text-white rounded-lg font-bold transition-colors"
                >
                  <Download className="w-5 h-5" />
                  {isGenerating ? '生成中...' : '生成IO表'}
                </button>
                {!hasValidConfig && (
                  <p className="text-gray-500 text-xs mt-2 text-center">
                    请先配置模块（添加盘柜和站点）
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
