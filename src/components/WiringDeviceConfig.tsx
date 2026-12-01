/**
 * PLC IO表生成系统 - 设备接线配置组件
 *
 * ===== 功能说明 =====
 * 配置设备类型的接线参数，用于信号接线表页面：
 * - 19种预设设备类型的线型、公共端、预设配置信息
 * - 自定义添加设备类型
 * - 导出/导入接线配置
 * - 重置为预设配置
 * - 打开详细接线配置弹窗（预留）
 *
 * ===== 预设设备类型 =====
 * Alarm、DET、EMO、LAU、SEI、CO2、Gas Cabinet、VDB、VDP、VMB、VMP、VG、
 * Heater、PT、SCR、EEF、PA、ACS、FM
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Plus, Trash2, RotateCcw, Settings, Download, Upload, X } from 'lucide-react';
import { PRESET_DEVICE_TYPES } from '../types';
import { useConfigStore } from '../store/configStore';

// ===== 类型定义 =====

interface WiringDevice {
  id: string;
  name: string;
  description: string;
  wireType: string;
  hasCommonTerminal: boolean;
  currentPreset: string;
  isCustom?: boolean;
  wiringNotConfigured?: boolean; // 标记自定义设备未完成接线配置
}

// ===== 工具函数 =====

const generateId = () => Math.random().toString(36).substring(2, 9);

// ===== 线型与公共端默认值映射 =====

interface WireDefault {
  wireType: string;
  hasCommonTerminal: boolean;
  currentPreset: string;
}

const WIRE_DEFAULTS: Record<string, WireDefault> = {
  Alarm:          { wireType: '2芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
  Power:          { wireType: '2芯非屏蔽线', hasCommonTerminal: false, currentPreset: '标准配置' },
  DET:            { wireType: '4芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
  EMO:            { wireType: '2芯线',     hasCommonTerminal: false, currentPreset: '双触点配置' },
  LAU:            { wireType: '4芯线',     hasCommonTerminal: false, currentPreset: '标准配置' },
  SEI:            { wireType: '2芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
  CO2:            { wireType: '4芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
  'Gas Cabinet':  { wireType: '多芯线缆',   hasCommonTerminal: true,  currentPreset: '标准配置' },
  VDB:            { wireType: '多芯线缆',   hasCommonTerminal: true,  currentPreset: '标准配置' },
  VDP:            { wireType: '多芯线缆',   hasCommonTerminal: true,  currentPreset: '标准配置' },
  VMB:            { wireType: '多芯线缆',   hasCommonTerminal: true,  currentPreset: '标准配置' },
  VMP:            { wireType: '多芯线缆',   hasCommonTerminal: true,  currentPreset: '标准配置' },
  VG:             { wireType: '2芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
  Heater:         { wireType: '2芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
  PT:             { wireType: '2芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
  SCR:            { wireType: '4芯线',     hasCommonTerminal: false, currentPreset: '标准配置' },
  EEF:            { wireType: '多芯线缆',   hasCommonTerminal: false, currentPreset: '标准配置' },
  PA:             { wireType: '2芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
  ACS:            { wireType: '多芯线缆',   hasCommonTerminal: true,  currentPreset: '标准配置' },
  FM:             { wireType: '2芯屏蔽线', hasCommonTerminal: true,  currentPreset: '标准配置' },
};

const DEFAULT_WIRE: WireDefault = { wireType: '2芯线', hasCommonTerminal: false, currentPreset: '' };

// 从 PRESET_DEVICE_TYPES（不含 Panel）生成预设接线设备
const initDevices = (): WiringDevice[] =>
  PRESET_DEVICE_TYPES
    .filter((dt) => dt.name !== 'Panel')
    .map((dt) => ({
      id: generateId(),
      name: dt.name,
      description: dt.description,
      ...WIRE_DEFAULTS[dt.name],
    }));

// ===== 组件 =====

export const WiringDeviceConfigPanel: React.FC = () => {
  const [devices, setDevices] = useState<WiringDevice[]>(initDevices);
  const [newDeviceName, setNewDeviceName] = useState('');
  const [selectedDevice, setSelectedDevice] = useState<WiringDevice | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [importError, setImportError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // 从全局 store 获取设备类型顺序，用于同步接线配置的排序
  const storeDeviceTypes = useConfigStore((s) => s.deviceTypes);

  // 同步接线设备的顺序与设备类型配置页面一致
  useEffect(() => {
    setDevices((prev) => {
      // 构建现有接线配置的映射（按 name + isCustom 匹配）
      const wiringMap = new Map<string, WiringDevice>();
      prev.forEach((d) => wiringMap.set(d.name, d));

      // 按 store 中的设备顺序重建列表
      const reordered: WiringDevice[] = [];
      storeDeviceTypes.forEach((dt) => {
        if (dt.name === 'Panel') return; // Panel 不需要接线配置
        const existing = wiringMap.get(dt.name);
        if (existing) {
          // 如果已有接线配置，清除未配置标记
          if (existing.wiringNotConfigured && existing.wireType) {
            reordered.push({ ...existing, wiringNotConfigured: false });
          } else {
            reordered.push(existing);
          }
        } else if (dt.isCustom) {
          // 自定义设备在设备类型配置中存在但接线配置中不存在 → 新增未配置设备
          reordered.push({
            id: generateId(),
            name: dt.name,
            description: dt.description || '',
            wireType: '',
            hasCommonTerminal: false,
            currentPreset: '',
            isCustom: true,
            wiringNotConfigured: true, // 标记为未配置接线
          });
        }
      });

      // 保留仅在接线配置中存在但不在 store 中的设备（安全措施）
      const storeNames = new Set(storeDeviceTypes.filter(d => d.name !== 'Panel').map(d => d.name));
      prev.forEach((d) => {
        if (!storeNames.has(d.name)) {
          reordered.push(d);
        }
      });

      return reordered;
    });
  }, [storeDeviceTypes]);

  // 检查是否存在未完成接线配置的自定义设备
  const hasUnconfiguredDevices = devices.some(
    (d) => d.isCustom && (d.wiringNotConfigured || !d.wireType)
  );

  const handleExportWithCheck = useCallback(() => {
    if (hasUnconfiguredDevices) {
      const names = devices
        .filter((d) => d.isCustom && (d.wiringNotConfigured || !d.wireType))
        .map((d) => d.name)
        .join('、');
      setImportError(`以下自定义设备未完成接线配置，无法导出：${names}。请先在设备接线配置中完成配置。`);
      return;
    }
    handleExport();
  }, [hasUnconfiguredDevices, devices]);

  const handleImportWithCheck = useCallback(() => {
    if (hasUnconfiguredDevices) {
      const names = devices
        .filter((d) => d.isCustom && (d.wiringNotConfigured || !d.wireType))
        .map((d) => d.name)
        .join('、');
      setImportError(`以下自定义设备未完成接线配置，无法导入：${names}。请先在设备接线配置中完成配置。`);
      return;
    }
    fileInputRef.current?.click();
  }, [hasUnconfiguredDevices, devices]);

  // ---------- 操作：添加自定义设备 ----------
  const handleAddDevice = () => {
    const name = newDeviceName.trim();
    if (!name) return;
    // 避免重名
    if (devices.some((d) => d.name === name)) {
      setImportError(`设备类型 "${name}" 已存在`);
      return;
    }
    const newDevice: WiringDevice = {
      id: generateId(),
      name,
      description: '',
      wireType: '2芯线',
      hasCommonTerminal: false,
      currentPreset: '',
      isCustom: true,
    };
    setDevices((prev) => [...prev, newDevice]);
    setNewDeviceName('');
    setImportError('');
  };

  // ---------- 操作：删除自定义设备 ----------
  const handleDelete = (id: string) => {
    setDevices((prev) => prev.filter((d) => d.id !== id));
  };

  // ---------- 操作：重置 ----------
  const handleReset = () => {
    setDevices(initDevices());
    setImportError('');
  };

  // ---------- 操作：导出 ----------
  const handleExport = () => {
    const data = JSON.stringify(devices, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wiring-config-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ---------- 操作：导入 ----------
  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const imported = JSON.parse(event.target?.result as string);
        if (Array.isArray(imported)) {
          setDevices(imported);
          setImportError('');
        } else {
          setImportError('配置文件格式不正确');
        }
      } catch {
        setImportError('无法解析配置文件');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // ---------- 操作：打开详细配置弹窗 ----------
  const openDetail = (device: WiringDevice) => {
    setSelectedDevice(device);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setSelectedDevice(null);
  };

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      {/* ===== 头部 ===== */}
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-white font-bold text-base flex items-center gap-2">
          <span className="text-orange-500">&#9679;</span>
          设备接线配置
        </h3>
        <div className="flex items-center gap-1">
          <button
            onClick={handleExportWithCheck}
            className="flex items-center gap-1 px-2 py-0.5 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded text-xs transition-colors"
            title="导出配置"
          >
            <Download className="w-3 h-3" />
            导出
          </button>
          <button
            onClick={handleImportWithCheck}
            className="flex items-center gap-1 px-2 py-0.5 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded text-xs transition-colors"
            title="导入配置"
          >
            <Upload className="w-3 h-3" />
            导入
          </button>
          <button
            onClick={handleReset}
            className="flex items-center gap-1 px-2 py-0.5 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded text-xs transition-colors"
            title="重置为预设配置"
          >
            <RotateCcw className="w-3 h-3" />
            重置
          </button>
        </div>
      </div>

      {/* ===== 导入错误提示 ===== */}
      {importError && (
        <div className="mb-2 px-2 py-1 bg-red-900/50 text-red-400 text-xs rounded">
          {importError}
        </div>
      )}

      {/* ===== 隐藏的文件输入 ===== */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        onChange={handleImport}
        className="hidden"
      />

      {/* ===== 添加自定义设备 ===== */}
      <div className="mb-2 flex gap-2">
        <input
          type="text"
          value={newDeviceName}
          onChange={(e) => setNewDeviceName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAddDevice()}
          placeholder="输入自定义设备类型名称"
          className="flex-1 bg-gray-700 text-white px-3 py-1.5 rounded text-sm border border-gray-600 focus:border-orange-500 focus:outline-none"
        />
        <button
          onClick={handleAddDevice}
          disabled={!newDeviceName.trim()}
          className="flex items-center gap-1 px-3 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:bg-gray-600 disabled:text-gray-400 text-white rounded text-sm transition-colors"
        >
          <Plus className="w-3 h-3" />
          添加
        </button>
      </div>

      {/* ===== 表格 ===== */}
      <div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-700 text-gray-300">
              <th className="px-2 py-1 text-center w-8 align-middle">#</th>
              <th className="px-2 py-1 text-left w-48 align-middle">设备类型</th>
              <th className="px-2 py-1 text-left align-middle">线型</th>
              <th className="px-2 py-1 text-center w-20 align-middle">公共端</th>
              <th className="px-2 py-1 text-center w-20 align-middle">预设配置</th>
              <th className="px-2 py-1 text-center w-14 align-middle">操作</th>
            </tr>
          </thead>
          <tbody className="align-middle">
            {devices.map((device, index) => (
              <tr
                key={device.id}
                className={`border-b border-gray-700 ${
                  device.wiringNotConfigured ? 'bg-red-900/10' : device.isCustom ? 'bg-gray-750' : 'bg-gray-800'
                } hover:bg-gray-700`}
              >
                {/* 序号 */}
                <td className="px-2 py-1 text-center text-gray-400 align-middle">{index + 1}</td>

                {/* 设备类型 */}
                <td className="px-2 py-1 align-middle">
                  <span
                    className={`font-medium text-xs cursor-default ${device.wiringNotConfigured ? 'text-red-400' : 'text-white'}`}
                    title={device.description || undefined}
                  >
                    {device.name}
                  </span>
                  {device.isCustom && !device.wiringNotConfigured && (
                    <span className="text-orange-400 text-xs ml-1">(自定义)</span>
                  )}
                  {device.wiringNotConfigured && (
                    <span className="text-red-500 text-xs ml-1 bg-red-900/30 px-1 rounded">未配置</span>
                  )}
                </td>

                {/* 线型 */}
                <td className="px-2 py-1 text-gray-300 text-xs align-middle">{device.wireType}</td>

                {/* 公共端 */}
                <td className="px-2 py-1 text-center align-middle">
                  {device.hasCommonTerminal ? (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs bg-green-500/10 text-green-400 border border-green-500/30">
                      是
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs bg-gray-700 text-gray-500 border border-gray-600">
                      否
                    </span>
                  )}
                </td>

                {/* 预设配置 */}
                <td className="px-2 py-1 text-center align-middle">
                  {device.currentPreset ? (
                    <span className="text-orange-400 text-xs">{device.currentPreset}</span>
                  ) : (
                    <span className="text-gray-500 text-xs">-</span>
                  )}
                </td>

                {/* 操作 */}
                <td className="px-2 py-1 text-center align-middle">
                  <div className="flex justify-center items-center gap-1">
                    <button
                      onClick={() => openDetail(device)}
                      className="p-1 hover:bg-gray-600 text-orange-400 hover:text-white rounded transition-colors"
                      title="详细配置"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                    {device.isCustom && (
                      <button
                        onClick={() => handleDelete(device.id)}
                        className="p-1 hover:bg-red-600 text-gray-400 hover:text-white rounded transition-colors"
                        title="删除"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ===== 底部说明 ===== */}
      <div className="mt-2 text-gray-400 text-xs space-y-0.5">
        <p>&#9679; 预设设备类型不可删除，线型与公共端为只读属性</p>
        <p>&#9679; 自定义设备类型可删除</p>
        <p>&#9679; 设备类型配置中新增的自定义设备会自动同步到接线配置，需手动完成接线参数</p>
        <p>&#9679; 存在未配置接线参数的自定义设备时，禁止导入/导出操作</p>
        <p>&#9679; 点击重置恢复预设接线配置</p>
        <p>&#9679; 点击配置按钮查看设备接线详细信息</p>
      </div>

      {/* ===== 详细配置弹窗 ===== */}
      {selectedDevice && modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={closeModal}
        >
          <div
            className="bg-gray-800 rounded-xl p-6 border border-gray-700 max-w-lg w-full mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-bold text-base">
                {selectedDevice.name} 接线详细配置
              </h3>
              <button
                onClick={closeModal}
                className="p-1 hover:bg-gray-600 text-gray-400 hover:text-white rounded transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 当前接线信息概览 */}
            <div className="space-y-3 mb-4">
              <div className="flex items-center justify-between px-3 py-2 bg-gray-700/50 rounded">
                <span className="text-gray-400 text-sm">线型</span>
                <span className="text-gray-200 text-sm">{selectedDevice.wireType}</span>
              </div>
              <div className="flex items-center justify-between px-3 py-2 bg-gray-700/50 rounded">
                <span className="text-gray-400 text-sm">公共端</span>
                <span className="text-gray-200 text-sm">
                  {selectedDevice.hasCommonTerminal ? '是' : '否'}
                </span>
              </div>
              <div className="flex items-center justify-between px-3 py-2 bg-gray-700/50 rounded">
                <span className="text-gray-400 text-sm">预设配置</span>
                <span className={selectedDevice.currentPreset ? 'text-orange-400 text-sm' : 'text-gray-500 text-sm'}>
                  {selectedDevice.currentPreset || '无'}
                </span>
              </div>
            </div>

            <p className="text-gray-400 text-sm">
              详细接线配置功能待后续完善，敬请期待。
            </p>

            <div className="mt-4 flex justify-end">
              <button
                onClick={closeModal}
                className="px-4 py-1.5 bg-gray-600 hover:bg-gray-500 text-white rounded text-sm transition-colors"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
