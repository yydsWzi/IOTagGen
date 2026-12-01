/**
 * 信号拉线表页面
 * 左侧设备接线配置，右侧导入 IO 详情表并查看统计
 */

import React, { useState } from 'react';
import { FileSpreadsheet, Download } from 'lucide-react';
import { WiringDeviceConfigPanel } from '../components/WiringDeviceConfig';
import { IODetailImporter } from '../components/IODetailImporter';
import type { ImportedIODetail } from '../components/IODetailImporter';
import { useConfigStore } from '../store/configStore';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../components/BusyInteractionGuard';

export const SignalTablePage: React.FC = () => {
  const { config } = useConfigStore();
  const [importedDetails, setImportedDetails] = useState<ImportedIODetail[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const handleIODetailsImported = (details: ImportedIODetail[]) => {
    setImportedDetails(details);
  };

  const handleGenerateSignalTable = async () => {
    if (importedDetails.length === 0) {
      alert('请先导入IO详情表');
      return;
    }

    setIsGenerating(true);
    await waitForBusyGuardPaint();

    try {
      // TODO: 根据IO详情数据 + 设备接线配置生成信号拉线表Excel
      console.log('生成信号拉线表，IO详情点数:', importedDetails.length);
      alert('信号拉线表生成功能开发中...');
    } catch (error) {
      console.error('生成信号拉线表失败:', error);
      alert('生成信号拉线表失败，请检查日志');
    } finally {
      setIsGenerating(false);
    }
  };

  const hasImportData = importedDetails.length > 0;

  // 统计导入数据
  const uniqueCabinets = [...new Set(importedDetails.map(d => d.cabinetName))];
  const uniqueDevices = [...new Set(importedDetails.map(d => d.equipmentType).filter(Boolean))];
  const diCount = importedDetails.filter(d => d.ioType === 'DI').length;
  const doCount = importedDetails.filter(d => d.ioType === 'DO').length;
  const aiCount = importedDetails.filter(d => d.ioType === 'AI').length;
  const aoCount = importedDetails.filter(d => d.ioType === 'AO').length;

  return (
    <div className="p-4 h-full overflow-auto">
      <BusyInteractionGuard active={isGenerating} />
      <div className="mb-4 flex items-center gap-2">
        <FileSpreadsheet className="w-5 h-5 text-orange-500" />
        <h2 className="text-white font-bold text-lg">信号拉线表</h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 左侧：设备接线配置 */}
        <div>
          <WiringDeviceConfigPanel />
        </div>

        {/* 右侧：导入IO详情表 + 生成 */}
        <div className="space-y-4">
          <IODetailImporter onIODetailsImported={handleIODetailsImported} />

          <div className="bg-gray-800 rounded-lg p-4">
            <h3 className="text-white font-bold text-lg flex items-center gap-2 mb-4">
              <span className="text-orange-500">●</span>
              信号拉线表配置
            </h3>

            <div className="space-y-3 text-sm">
              <div className="text-gray-400">
                <p>导入 IO 详情表后可查看盘柜和点位统计。Excel 导出仍在开发中。</p>
              </div>

              {hasImportData && (
                <div className="p-3 bg-green-900/30 rounded-lg">
                  <h4 className="text-green-400 font-bold mb-2">已导入IO详情</h4>
                  <p className="text-gray-300 text-sm">
                    共 {importedDetails.length} 个点位，{uniqueCabinets.length} 个盘柜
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

              <div className="mt-6 p-3 bg-gray-700 rounded">
                <h4 className="text-white font-bold mb-2">功能说明</h4>
                <ul className="text-gray-300 space-y-1 list-disc list-inside">
                  <li>配置设备接线参数（线型、公共端等）</li>
                  <li>从IO表Excel导入设备IO详情数据</li>
                </ul>
              </div>

              <div className="mt-6">
                <button
                  onClick={handleGenerateSignalTable}
                  disabled={!hasImportData || isGenerating}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-600 disabled:text-gray-400 text-white rounded-lg font-bold transition-colors"
                >
                  <Download className="w-5 h-5" />
                  {isGenerating ? '生成中...' : '生成信号拉线表'}
                </button>
                {!hasImportData && (
                  <p className="text-gray-500 text-xs mt-2 text-center">
                    请先导入IO详情表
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
