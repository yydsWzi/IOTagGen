/**
 * PLC IO表生成系统 - 参数配置组件
 * 
 * ===== 功能说明 =====
 * 配置模块容量和IO地址起始值，包括：
 * - 模块容量设置（DI/DO/AI/AO点数）
 * - IO地址配置（根据地址策略显示不同配置项）
 * - 重置按钮（重置地址配置并重新计算）
 * 
 * ===== 地址配置 =====
 * 标准策略（ET200SP/ET200M）：
 *   - DI起始地址（默认0）
 *   - DO起始地址（默认0）
 *   - AI起始地址（默认512）
 *   - AO起始地址（默认512）
 * 
 * ET200SP HA策略：
 *   - DI模块I区起始地址（默认0）
 *   - DO模块Q区起始地址（默认0）
 *   - DO模块I区起始地址（默认4000）
 *   - AI模块I区起始地址（默认512）
 *   - AO模块Q区起始地址（默认512）
 *   - AO模块I区起始地址（默认4500）
 * 
 * ===== 交互说明 =====
 * - 修改模块容量后自动重新计算所有地址
 * - 修改起始地址后点击重置按钮可重新计算
 */

import { Settings, Cog, RotateCcw } from 'lucide-react';
import { getStationCommunication } from '../export/tools/StationCommunication';
import { useConfigStore } from '../store/configStore';

export const ParameterConfig = () => {
  const {
    config,
    setDiModuleSize,
    setDoModuleSize,
    setAiModuleSize,
    setAoModuleSize,
    setDiStart,
    setDoStart,
    setAiStart,
    setAoStart,
    setEt200spHaDiStart,
    setEt200spHaDoIStart,
    setEt200spHaDoQStart,
    setEt200spHaAiStart,
    setEt200spHaAoIStart,
    setEt200spHaAoQStart,
    resetAddresses,
  } = useConfigStore();
  const {
    plcType,
    diModuleSize,
    doModuleSize,
    aiModuleSize,
    aoModuleSize,
    addressStrategy,
    diStart,
    doStart,
    aiStart,
    aoStart,
    et200spHaDiStart,
    et200spHaDoIStart,
    et200spHaDoQStart,
    et200spHaAiStart,
    et200spHaAoIStart,
    et200spHaAoQStart,
  } = config;

  const isET200SPHA = addressStrategy === 'et200sp-ha';
  const isSiemens = plcType === 'siemens';
  const communication = getStationCommunication(config);
  const communicationIssues = [...communication.issues.values()];

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <div className="flex items-center gap-2 mb-4">
        <Settings className="w-5 h-5 text-orange-400" />
        <h3 className="text-white font-semibold">参数配置</h3>
      </div>

      <div className="space-y-4">
        <div>
          <h4 className="flex items-center gap-2 text-gray-400 text-sm mb-2">
            <Cog className="w-4 h-4" />
            模块容量配置
          </h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-gray-400 text-xs block mb-1">DI模块点数</label>
              <input
                type="number"
                value={diModuleSize}
                onChange={(e) => setDiModuleSize(parseInt(e.target.value) || 32)}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="text-gray-400 text-xs block mb-1">DO模块点数</label>
              <input
                type="number"
                value={doModuleSize}
                onChange={(e) => setDoModuleSize(parseInt(e.target.value) || 32)}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="text-gray-400 text-xs block mb-1">AI模块点数</label>
              <input
                type="number"
                value={aiModuleSize}
                onChange={(e) => setAiModuleSize(parseInt(e.target.value) || 16)}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
              />
            </div>
            <div>
              <label className="text-gray-400 text-xs block mb-1">AO模块点数</label>
              <input
                type="number"
                value={aoModuleSize}
                onChange={(e) => setAoModuleSize(parseInt(e.target.value) || 16)}
                className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          {isSiemens && (
            <div className="mt-3 p-3 bg-gray-700 rounded-lg">
              <div className="flex items-center justify-between mb-3">
                <h5 className="text-gray-300 text-sm font-medium">I/O 地址配置</h5>
                <button
                  onClick={resetAddresses}
                  className="flex items-center gap-1 px-2 py-1 text-xs bg-gray-600 hover:bg-gray-500 text-gray-300 rounded transition-colors"
                  title="重置为默认值"
                >
                  <RotateCcw className="w-3 h-3" />
                  重置
                </button>
              </div>
              {isET200SPHA ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">DI模块I区起始地址</label>
                    <input
                      type="number"
                      min={0}
                      max={8192}
                      step={1}
                      value={et200spHaDiStart}
                      onChange={(e) => setEt200spHaDiStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">DO模块I区起始地址</label>
                    <input
                      type="number"
                      min={0}
                      max={8192}
                      step={1}
                      value={et200spHaDoIStart}
                      onChange={(e) => setEt200spHaDoIStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">DO模块Q区起始地址</label>
                    <input
                      type="number"
                      min={0}
                      max={8192}
                      step={1}
                      value={et200spHaDoQStart}
                      onChange={(e) => setEt200spHaDoQStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">AI模块I区起始地址</label>
                    <input
                      type="number"
                      min={0}
                      max={8192}
                      step={1}
                      value={et200spHaAiStart}
                      onChange={(e) => setEt200spHaAiStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">AO模块I区起始地址</label>
                    <input
                      type="number"
                      min={0}
                      max={8192}
                      step={1}
                      value={et200spHaAoIStart}
                      onChange={(e) => setEt200spHaAoIStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">AO模块Q区起始地址</label>
                    <input
                      type="number"
                      min={0}
                      max={8192}
                      step={1}
                      value={et200spHaAoQStart}
                      onChange={(e) => setEt200spHaAoQStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">DI模块起始地址</label>
                    <input
                      type="number"
                      min={0}
                      max={8192}
                      step={1}
                      value={diStart}
                      onChange={(e) => setDiStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">DO模块起始地址</label>
                    <input
                      type="number"
                      min={0}
                      max={8192}
                      step={1}
                      value={doStart}
                      onChange={(e) => setDoStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">AI模块起始地址</label>
                    <input
                      type="number"
                      value={aiStart}
                      min={0}
                      max={8192}
                      step={1}
                      onChange={(e) => setAiStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">AO模块起始地址</label>
                    <input
                      type="number"
                      value={aoStart}
                      min={0}
                      max={8192}
                      step={1}
                      onChange={(e) => setAoStart(Number(e.target.value))}
                      className="w-full bg-gray-600 border border-gray-500 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
              )}
              <div className="mt-3 text-xs text-gray-400 space-y-1">
                <p>I区和Q区相互独立，地址范围均为 0-8192。</p>
                <p>地址必须为非负整数；每个地址包含 8 bit。</p>
              </div>
            </div>
          )}
        </div>

        {communicationIssues.length > 0 && (
          <ul role="alert" className="space-y-1 text-xs text-red-300">
            {communicationIssues.map((message) => <li key={message}>{message}</li>)}
          </ul>
        )}
      </div>
    </div>
  );
};
