/**
 * PLC IO表生成系统 - 设备类型配置组件
 * 
 * ===== 功能说明 =====
 * 配置设备类型的IO点数，用于IO表生成功能：
 * - 预设设备类型列表（Alarm、DET、EMO等16种）
 * - 自定义添加设备类型
 * - 编辑DI、DO、AI、AO点数
 * - 重置为预设配置
 * 
 * ===== 预设设备类型 =====
 * Alarm、DET、EMO、LAU、SEI、CO2、GC、VMB、VMP、VG、
 * Heater、PT、EEF、PA、ACS、FM
 */

import React, { useState, useRef, useCallback } from 'react';
import { Plus, Trash2, RotateCcw, Edit2, Check, X, Settings, Download, Upload, GripVertical } from 'lucide-react';
import { useConfigStore } from '../store/configStore';
import { DeviceTypeConfig, PresetPointConfig, CustomDevicePoint, PRESET_DEVICE_TYPES } from '../types';
import { generateDevicePoints } from '../export/tools/TagNameGenerator';
import { findMatchingDeviceType } from '../export/tools/DeviceInfoImporter';
import ValveDeviceModal from './ValveDeviceModal';
import CustomDevicePointsModal from './CustomDevicePointsModal';

const pointColumns = [
  { type: 'DI', field: 'diPoints', color: 'text-yellow-400' },
  { type: 'DO', field: 'doPoints', color: 'text-blue-400' },
  { type: 'AI', field: 'aiPoints', color: 'text-purple-400' },
  { type: 'AO', field: 'aoPoints', color: 'text-green-400' },
] as const;

export const DeviceTypeConfigPanel = () => {
  const {
    deviceTypes,
    addDeviceType,
    insertDeviceType,
    removeDeviceType,
    updateDeviceType,
    reorderDeviceType,
    resetDeviceTypes,
  } = useConfigStore();

  // 拖拽排序状态
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const handleDragStart = useCallback((e: React.DragEvent, index: number) => {
    setDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragIndex !== null && dragIndex !== index) {
      setDropIndex(index);
    }
  }, [dragIndex]);

  const handleDrop = useCallback((e: React.DragEvent, toIndex: number) => {
    e.preventDefault();
    if (dragIndex !== null && dragIndex !== toIndex) {
      reorderDeviceType(dragIndex, toIndex);
    }
    setDragIndex(null);
    setDropIndex(null);
  }, [dragIndex, reorderDeviceType]);

  const handleDragEnd = useCallback(() => {
    setDragIndex(null);
    setDropIndex(null);
  }, []);

  const [newDeviceName, setNewDeviceName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Partial<DeviceTypeConfig>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<DeviceTypeConfig | null>(null);
  const [importError, setImportError] = useState<string>('');
  const [customPointsModalOpen, setCustomPointsModalOpen] = useState(false);
  const [pendingEditId, setPendingEditId] = useState<string | null>(null);
  const [pointPreview, setPointPreview] = useState<{
    type: CustomDevicePoint['ioType'];
    deviceName: string;
    points: CustomDevicePoint[];
  } | null>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const openPointPreview = (device: DeviceTypeConfig, type: CustomDevicePoint['ioType'], trigger: HTMLButtonElement) => {
    const prefix = device.name + '_';
    const points = generateDevicePoints(device.name, device)
      .filter(point => point.ioType === type)
      .map(point => ({
        ...point,
        tagName: point.tagName.startsWith(prefix) ? point.tagName.slice(prefix.length) : point.tagName,
        comment: point.comment.startsWith(prefix) ? point.comment.slice(prefix.length) : point.comment,
      }));
    previewTrigger.current = trigger;
    setPointPreview({ deviceName: device.name, type, points });
  };

  // 判断是否为阀门设备（使用弹窗配置）
  const isValveDevice = (device: DeviceTypeConfig) => {
    return ['VDB', 'VMB', 'VDP', 'VMP'].includes(device.name);
  };

  // 导出设备类型配置
  const handleExport = () => {
    const data = JSON.stringify(deviceTypes, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `device-types-config-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // 导入设备类型配置
  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedData = JSON.parse(event.target?.result as string);
        if (Array.isArray(importedData)) {
          importedData.forEach((device: DeviceTypeConfig) => {
            // 尝试按 id 或 name 查找已有设备
            const existing = deviceTypes.find(dt => dt.id === device.id || dt.name === device.name);
            if (existing) {
              updateDeviceType(existing.id, device);
            } else {
              // 新设备：添加到列表
              insertDeviceType(device);
            }
          });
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

  // 打开弹窗
  const openModal = (device: DeviceTypeConfig) => {
    setSelectedDevice(device);
    setModalOpen(true);
  };

  // 保存弹窗配置
  const handleModalSave = (updatedDevice: DeviceTypeConfig) => {
    updateDeviceType(updatedDevice.id, updatedDevice);
  };

  const calculatePoints = (device: DeviceTypeConfig, preset: PresetPointConfig) => {
    if (preset.configType === 'dry-contact' || preset.configType === 'ethernet') {
      const points = generateDevicePoints(device.name, {
        ...device,
        currentConfigType: preset.configType,
        onlyPT: false,
      });
      return {
        diPoints: points.filter(point => point.ioType === 'DI').length,
        doPoints: points.filter(point => point.ioType === 'DO').length,
        aiPoints: points.filter(point => point.ioType === 'AI').length,
        aoPoints: points.filter(point => point.ioType === 'AO').length,
      };
    }
    return {
      diPoints: preset.diPoints,
      doPoints: preset.doPoints,
      aiPoints: preset.aiPoints,
      aoPoints: preset.aoPoints,
    };
  };

  const handlePresetClick = (device: DeviceTypeConfig, preset: PresetPointConfig) => {
    const points = calculatePoints(device, preset);
    const updates: Partial<DeviceTypeConfig> = {
      diPoints: points.diPoints,
      doPoints: points.doPoints,
      aiPoints: points.aiPoints,
      aoPoints: points.aoPoints,
      selectedPresetName: preset.name,
    };
    // 如果预设配置有configType，也更新currentConfigType
    if (preset.configType) {
      updates.currentConfigType = preset.configType;
    }
    if ((device.name === 'VMP' || device.name === 'VDP') && preset.configType) {
      updates.onlyPT = false;
    }
    updateDeviceType(device.id, updates);
  };

  const handleAddDevice = () => {
    const name = newDeviceName.trim();
    if (!name) return;
    if (findMatchingDeviceType(deviceTypes, name)) {
      setImportError(`设备类型或别名「${name}」已存在。`);
      return;
    }
    addDeviceType(name);
    setNewDeviceName('');
    setImportError('');
  };

  const startEdit = (device: DeviceTypeConfig) => {
    const matchingPresets = device.presetConfigs.filter((preset) =>
      preset.diPoints === device.diPoints
      && preset.doPoints === device.doPoints
      && preset.aiPoints === device.aiPoints
      && preset.aoPoints === device.aoPoints
    );
    setEditingId(device.id);
    setEditValues({
      name: device.name,
      description: device.description,
      aliases: device.aliases,
      diPoints: device.diPoints,
      doPoints: device.doPoints,
      aiPoints: device.aiPoints,
      aoPoints: device.aoPoints,
      inputValves: device.inputValves,
      outputValves: device.outputValves,
      secondPower: device.secondPower,
      doorAlarm: device.doorAlarm,
      tempAlarm: device.tempAlarm,
      statusFeedback: device.statusFeedback,
      selectedPresetName: device.selectedPresetName
        || (matchingPresets.length === 1 && !(device.name === 'LAU' && device.customPoints?.length)
          ? matchingPresets[0].name : undefined),
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditValues({});
  };

  const saveEdit = () => {
    if (editingId && editValues) {
      const totalPoints = (editValues.diPoints || 0) + (editValues.doPoints || 0) + (editValues.aiPoints || 0) + (editValues.aoPoints || 0);
      const currentDevice = deviceTypes.find(d => d.id === editingId);
      if (!currentDevice) return;

      // DET 和 LAU 的内置预设自带完整点位定义。
      if (currentDevice.name === 'DET' || currentDevice.name === 'LAU') {
        const selectedPreset = currentDevice.presetConfigs.find((preset) =>
          preset.name === editValues.selectedPresetName
          && preset.diPoints === (editValues.diPoints ?? 0)
          && preset.doPoints === (editValues.doPoints ?? 0)
          && preset.aiPoints === (editValues.aiPoints ?? 0)
          && preset.aoPoints === (editValues.aoPoints ?? 0)
        );
        if (selectedPreset) {
          updateDeviceType(editingId, {
            ...editValues,
            selectedPresetName: selectedPreset.name,
            customPoints: [],
          });
          setEditingId(null);
          setEditValues({});
          return;
        }
      }

      const isCustomDevice = currentDevice?.isCustom === true;
      const valveDeviceNames = ['VDB', 'VDP', 'VMB', 'VMP'];
      const isValveDevice = valveDeviceNames.includes(currentDevice.name);

      if (isCustomDevice && totalPoints >= 1) {
        // 自定义设备：弹出自定义点位配置弹窗
        setPendingEditId(editingId);
        setCustomPointsModalOpen(true);
      } else if (!isCustomDevice && !isValveDevice && totalPoints >= 1) {
        // 非阀门预设设备：检查点位是否被手动修改过
        const presetDefault = PRESET_DEVICE_TYPES.find(p => p.name === currentDevice.name);
        if (presetDefault) {
          // Panel 设备需要考虑第二电源和开门报警对默认 DI 的影响
          let defaultDi = presetDefault.diPoints;
          let defaultDo = presetDefault.doPoints;
          let defaultAi = presetDefault.aiPoints;
          let defaultAo = presetDefault.aoPoints;

          if (currentDevice.name === 'Panel') {
            defaultDi = 3;
            if (editValues.secondPower === 'N' || editValues.secondPower === 'E') defaultDi += 1;
            if (editValues.doorAlarm) defaultDi += 1;
            if (editValues.tempAlarm) defaultDi += 1;
          }

          const pointsModified =
            (editValues.diPoints ?? 0) !== defaultDi ||
            (editValues.doPoints ?? 0) !== defaultDo ||
            (editValues.aiPoints ?? 0) !== defaultAi ||
            (editValues.aoPoints ?? 0) !== defaultAo;

          if (pointsModified) {
            // 点位被手动修改，弹窗要求填写每个点位的名称和注释
            setPendingEditId(editingId);
            setCustomPointsModalOpen(true);
          } else {
            updateDeviceType(editingId, editValues);
            setEditingId(null);
            setEditValues({});
          }
        } else {
          updateDeviceType(editingId, editValues);
          setEditingId(null);
          setEditValues({});
        }
      } else {
        updateDeviceType(editingId, editValues);
        setEditingId(null);
        setEditValues({});
      }
    }
  };

  const handleCustomPointsSave = (customPoints: CustomDevicePoint[]) => {
    if (pendingEditId && editValues) {
      const counts = customPoints.reduce(
        (acc, point) => {
          acc[point.ioType] += 1;
          return acc;
        },
        { DI: 0, DO: 0, AI: 0, AO: 0 }
      );
      updateDeviceType(pendingEditId, {
        ...editValues,
        ...(deviceTypes.find(device => device.id === pendingEditId)?.name === 'LAU' ? { selectedPresetName: undefined } : {}),
        diPoints: counts.DI,
        doPoints: counts.DO,
        aiPoints: counts.AI,
        aoPoints: counts.AO,
        customPoints,
      });
      setEditingId(null);
      setEditValues({});
      setPendingEditId(null);
    }
    setCustomPointsModalOpen(false);
  };

  const handleCustomPointsCancel = () => {
    setCustomPointsModalOpen(false);
    setPendingEditId(null);
  };

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-white font-bold text-base flex items-center gap-2">
          <span className="text-orange-500">●</span>
          设备类型配置
        </h3>
        <div className="flex items-center gap-1">
          <button
            onClick={handleExport}
            className="flex items-center gap-1 px-2 py-0.5 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded text-xs transition-colors"
            title="导出配置"
          >
            <Download className="w-3 h-3" />
            导出
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 px-2 py-0.5 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded text-xs transition-colors"
            title="导入配置"
          >
            <Upload className="w-3 h-3" />
            导入
          </button>
          <button
            onClick={resetDeviceTypes}
            className="flex items-center gap-1 px-2 py-0.5 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded text-xs transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            重置
          </button>
        </div>
      </div>

      {importError && (
        <div className="mb-2 px-2 py-1 bg-red-900/50 text-red-400 text-xs rounded">
          {importError}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        onChange={handleImport}
        className="hidden"
      />

      <div className="mb-2 flex gap-2">
        <input
          type="text"
          value={newDeviceName}
          onChange={(e) => setNewDeviceName(e.target.value)}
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

      <div>
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-700 text-gray-300">
              <th className="py-1 text-center w-8 align-middle">#</th>
              <th className="px-2 py-1 text-left w-24 align-middle">设备类型</th>
              <th className="px-2 py-1 text-center w-10 align-middle">DI</th>
              <th className="px-2 py-1 text-center w-10 align-middle">DO</th>
              <th className="px-2 py-1 text-center w-10 align-middle">AI</th>
              <th className="px-2 py-1 text-center w-10 align-middle">AO</th>
              <th className="px-2 py-1 text-center w-20 align-middle">预设配置</th>
              <th className="px-2 py-1 text-center w-14 align-middle">操作</th>
            </tr>
          </thead>
          <tbody className="align-middle">
            {deviceTypes.map((device, index) => {
              const isCurrentValveDevice = ['VDB', 'VMB', 'VDP', 'VMP'].includes(device.name);
              const isEditingValveDevice = editingId === device.id && isCurrentValveDevice;
              
              return (
                <React.Fragment key={device.id}>
                  <tr
                    className={`border-b border-gray-700 ${
                      device.isCustom ? 'bg-gray-750' : 'bg-gray-800'
                    } hover:bg-gray-700`}
                  >
                    {editingId === device.id ? (
                      <>
                        <td className="px-1 py-0.5 text-center text-gray-400 align-middle">
                          <div className="flex items-center justify-center gap-0.5">
                            <GripVertical className="w-3 h-3 text-gray-600" />
                            <span className="text-[10px] text-gray-500">{index + 1}</span>
                          </div>
                        </td>
                        <td className="px-2 py-0.5 align-middle">
                          <input
                            type="text"
                            value={editValues.name || ''}
                            onChange={(e) => setEditValues({ ...editValues, name: e.target.value })}
                            className="w-full bg-gray-700 text-white px-1 py-0.5 rounded text-xs border border-gray-600 focus:border-orange-500 focus:outline-none"
                          />
                          <input
                            type="text"
                            value={editValues.description || ''}
                            onChange={(e) => setEditValues({ ...editValues, description: e.target.value })}
                            placeholder="描述/注释"
                            className="w-full bg-gray-700 text-gray-400 px-1 py-0.5 rounded text-xs border border-gray-600 focus:border-orange-500 focus:outline-none mt-0.5"
                          />
                          <input
                            type="text"
                            value={(editValues.aliases || []).join(', ')}
                            onChange={(e) => setEditValues({ ...editValues, aliases: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                            placeholder="别名，用逗号分隔"
                            className="w-full bg-gray-700 text-gray-400 px-1 py-0.5 rounded text-xs border border-gray-600 focus:border-orange-500 focus:outline-none mt-0.5"
                          />
                        </td>
                        <td className="px-2 py-0.5 align-middle" colSpan={4}>
                          <div className="grid grid-cols-4 gap-1 text-center">
                            <input
                              type="number"
                              value={editValues.diPoints || 0}
                              onChange={(e) => setEditValues({ ...editValues, diPoints: parseInt(e.target.value) || 0, selectedPresetName: undefined })}
                              className="bg-gray-700 text-white px-1 py-0.5 rounded text-xs text-center border border-gray-600 focus:border-orange-500 focus:outline-none"
                              min="0"
                            />
                            <input
                              type="number"
                              value={editValues.doPoints || 0}
                              onChange={(e) => setEditValues({ ...editValues, doPoints: parseInt(e.target.value) || 0, selectedPresetName: undefined })}
                              className="bg-gray-700 text-white px-1 py-0.5 rounded text-xs text-center border border-gray-600 focus:border-orange-500 focus:outline-none"
                              min="0"
                            />
                            <input
                              type="number"
                              value={editValues.aiPoints || 0}
                              onChange={(e) => setEditValues({ ...editValues, aiPoints: parseInt(e.target.value) || 0, selectedPresetName: undefined })}
                              className="bg-gray-700 text-white px-1 py-0.5 rounded text-xs text-center border border-gray-600 focus:border-orange-500 focus:outline-none"
                              min="0"
                            />
                            <input
                              type="number"
                              value={editValues.aoPoints || 0}
                              onChange={(e) => setEditValues({ ...editValues, aoPoints: parseInt(e.target.value) || 0, selectedPresetName: undefined })}
                              className="bg-gray-700 text-white px-1 py-0.5 rounded text-xs text-center border border-gray-600 focus:border-orange-500 focus:outline-none"
                              min="0"
                            />
                          </div>
                          {isCurrentValveDevice && (
                            <div className="flex justify-center gap-4 mt-0.5">
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-gray-400">进:</span>
                                <input
                                  type="number"
                                  value={editValues.inputValves || 0}
                                  onChange={(e) => setEditValues({ ...editValues, inputValves: parseInt(e.target.value) || 0 })}
                                  className="w-10 bg-gray-700 text-white px-1 py-0.5 rounded text-xs text-center border border-gray-600 focus:border-orange-500 focus:outline-none"
                                  min="0"
                                />
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-gray-400">出:</span>
                                <input
                                  type="number"
                                  value={editValues.outputValves || 0}
                                  onChange={(e) => setEditValues({ ...editValues, outputValves: parseInt(e.target.value) || 0 })}
                                  className="w-10 bg-gray-700 text-white px-1 py-0.5 rounded text-xs text-center border border-gray-600 focus:border-orange-500 focus:outline-none"
                                  min="0"
                                />
                              </div>
                            </div>
                          )}
                          {device.name === 'Panel' && (
                            <div className="flex justify-center gap-4 mt-0.5">
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-gray-400">第二电源:</span>
                                <select
                                  value={editValues.secondPower || ''}
                                  onChange={(e) => {
                                    const newValue = e.target.value as 'E' | 'N' | null;
                                    const updates: Partial<DeviceTypeConfig> = { secondPower: newValue };
                                    let diPoints = 3;
                                    if (newValue) diPoints += 1;
                                    if (editValues.doorAlarm) diPoints += 1;
                                    if (editValues.tempAlarm) diPoints += 1;
                                    updates.diPoints = diPoints;
                                    setEditValues({ ...editValues, ...updates });
                                  }}
                                  className="bg-gray-700 text-white px-1 py-0.5 rounded text-xs border border-gray-600 focus:border-orange-500 focus:outline-none"
                                >
                                  <option value="">无</option>
                                  <option value="E">E</option>
                                  <option value="N">N</option>
                                </select>
                              </div>
                              <label className="flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editValues.doorAlarm || false}
                                  onChange={(e) => {
                                    const newValue = e.target.checked;
                                    const updates: Partial<DeviceTypeConfig> = { doorAlarm: newValue };
                                    let diPoints = 3;
                                    if (editValues.secondPower) diPoints += 1;
                                    if (newValue) diPoints += 1;
                                    if (editValues.tempAlarm) diPoints += 1;
                                    updates.diPoints = diPoints;
                                    setEditValues({ ...editValues, ...updates });
                                  }}
                                  className="w-3 h-3 text-orange-500 border-gray-500 rounded focus:ring-orange-500"
                                />
                                <span className="text-xs text-gray-300">开门报警</span>
                              </label>
                              <label className="flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editValues.tempAlarm || false}
                                  onChange={(e) => {
                                    const newValue = e.target.checked;
                                    const updates: Partial<DeviceTypeConfig> = { tempAlarm: newValue };
                                    let diPoints = 3;
                                    if (editValues.secondPower) diPoints += 1;
                                    if (editValues.doorAlarm) diPoints += 1;
                                    if (newValue) diPoints += 1;
                                    updates.diPoints = diPoints;
                                    setEditValues({ ...editValues, ...updates });
                                  }}
                                  className="w-3 h-3 text-orange-500 border-gray-500 rounded focus:ring-orange-500"
                                />
                                <span className="text-xs text-gray-300">温度报警</span>
                              </label>
                            </div>
                          )}
                          {device.name === 'EEF' && (
                            <div className="flex justify-center mt-0.5">
                              <label className="flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editValues.statusFeedback || false}
                                  onChange={(e) => {
                                    const newValue = e.target.checked;
                                    const updates: Partial<DeviceTypeConfig> = { statusFeedback: newValue };
                                    let diPoints = 0;
                                    if (newValue) diPoints += 1;
                                    updates.diPoints = diPoints;
                                    setEditValues({ ...editValues, ...updates });
                                  }}
                                  className="w-3 h-3 text-orange-500 border-gray-500 rounded focus:ring-orange-500"
                                />
                                <span className="text-xs text-gray-300">状态反馈</span>
                              </label>
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-0.5 text-center align-middle">
                          {device.presetConfigs.length > 0 ? (
                            <select
                              value={(() => {
                                const currentDi = editValues.diPoints ?? device.diPoints;
                                const currentDo = editValues.doPoints ?? device.doPoints;
                                const currentAi = editValues.aiPoints ?? device.aiPoints;
                                const currentAo = editValues.aoPoints ?? device.aoPoints;
                                const selectedIndex = device.presetConfigs.findIndex(p => p.name === editValues.selectedPresetName);
                                if (selectedIndex >= 0) return selectedIndex.toString();
                                if (device.name === 'LAU') return '-1';
                                return device.presetConfigs.findIndex(p =>
                                  p.diPoints === currentDi &&
                                  p.doPoints === currentDo &&
                                  p.aiPoints === currentAi &&
                                  p.aoPoints === currentAo
                                ).toString();
                              })()}
                              onChange={(e) => {
                                const selected = device.presetConfigs[parseInt(e.target.value)];
                                if (selected) {
                                  setEditValues({
                                    ...editValues,
                                    diPoints: selected.diPoints,
                                    doPoints: selected.doPoints,
                                    aiPoints: selected.aiPoints,
                                    aoPoints: selected.aoPoints,
                                    selectedPresetName: selected.name,
                                  });
                                }
                              }}
                              className="w-full bg-gray-700 text-white px-1 py-0.5 rounded text-xs text-center border border-gray-600 focus:border-orange-500 focus:outline-none"
                            >
                              {device.name === 'LAU' && <option value="-1" disabled>自定义</option>}
                              {device.presetConfigs.map((preset, idx) => (
                                <option key={idx} value={idx}>
                                  {preset.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-gray-500 text-xs">-</span>
                          )}
                        </td>
                        <td className="px-2 py-0.5 align-middle">
                          <div className="flex justify-center items-center">
                            <button
                              onClick={saveEdit}
                              className="p-1 bg-green-600 hover:bg-green-700 text-white rounded"
                            >
                              <Check className="w-3 h-3" />
                            </button>
                            <button
                              onClick={cancelEdit}
                              className="p-1 bg-gray-600 hover:bg-gray-500 text-white rounded"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </>
                    ) : (
                  <>
                    <td
                      className={`px-1 py-1 text-center align-middle cursor-grab active:cursor-grabbing select-none transition-colors ${
                        dragIndex === index ? 'bg-orange-500/20' : dropIndex === index ? 'bg-blue-500/20 border-t-2 border-blue-400' : ''
                      }`}
                      draggable
                      onDragStart={(e) => handleDragStart(e, index)}
                      onDragOver={(e) => handleDragOver(e, index)}
                      onDrop={(e) => handleDrop(e, index)}
                      onDragEnd={handleDragEnd}
                      title="拖拽调整优先级"
                    >
                      <div className="flex items-center justify-center gap-0.5">
                        <GripVertical className="w-3 h-3 text-gray-600" />
                        <span className="text-[10px] text-gray-500">{index + 1}</span>
                      </div>
                    </td>
                    <td className="px-2 py-1 text-white align-middle">
                      <span 
                        className={`${device.isCustom ? 'text-orange-400' : ''} cursor-help`}
                        title={device.description || undefined}
                      >
                        {device.name}
                        {(['VDB', 'VMB', 'VDP', 'VMP'].includes(device.name)) && (
                          <span className="ml-1 text-xs text-cyan-400">
                            ({device.inputValves}进{device.outputValves}出)
                          </span>
                        )}
                      </span>
                      {device.name === 'Panel' && device.secondPower && (
                        <span className="ml-1 text-xs text-yellow-400">
                          (第二电源:{device.secondPower})
                        </span>
                      )}
                      {device.name === 'Panel' && device.doorAlarm && (
                        <span className="ml-1 text-xs text-red-400">
                          (开门报警)
                        </span>
                      )}
                      {device.name === 'Panel' && device.tempAlarm && (
                        <span className="ml-1 text-xs text-red-400">
                          (温度报警)
                        </span>
                      )}
                      {device.name === 'EEF' && device.statusFeedback && (
                        <span className="ml-1 text-xs text-cyan-400">
                          (状态反馈)
                        </span>
                      )}
                      {(device.name === 'VDP' || device.name === 'VMP') && device.onlyPT && device.currentConfigType !== 'ethernet' && (
                        <span className="ml-1 text-xs text-cyan-400">（仅 PT）</span>
                      )}
                      {device.aliases.length > 0 && (
                        <span className="ml-1 text-xs text-gray-400">
                          ({device.aliases.join(', ')})
                        </span>
                      )}
                      {device.isCustom && (
                        <span className="ml-1 text-xs text-gray-500">(自定义)</span>
                      )}
                    </td>
                    {pointColumns.map(({ type, field, color }) => (
                      <td key={type} className="px-2 py-1 text-center align-middle">
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          aria-label={`查看 ${device.name} 的 ${type} 点位（${device[field]} 个）`}
                          onClick={event => openPointPreview(device, type, event.currentTarget)}
                          className={`rounded px-1 tabular-nums underline decoration-dotted underline-offset-2 hover:bg-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current ${color}`}
                        >
                          {device[field]}
                        </button>
                      </td>
                    ))}
                    <td className="px-2 py-1 text-center align-middle">
                      {device.presetConfigs.length > 0 ? (
                        <span className="text-gray-300 text-xs">
                          {(() => {
                            if (device.selectedPresetName) {
                              const selectedPreset = device.presetConfigs.find(p => p.name === device.selectedPresetName);
                              if (selectedPreset) return selectedPreset.name;
                            }
                            // 阀门设备使用 currentConfigType 区分干接点/以太网。
                            if (device.name === 'LAU' && device.customPoints?.length) return '自定义';
                            if (device.currentConfigType && device.name !== 'LAU') {
                              const matchedPreset = device.presetConfigs.find(p => p.configType === device.currentConfigType);
                              return matchedPreset ? matchedPreset.name : '-';
                            }
                            // 否则使用点位匹配
                            const matchedIndex = device.presetConfigs.findIndex(p =>
                              p.diPoints === device.diPoints &&
                              p.doPoints === device.doPoints &&
                              p.aiPoints === device.aiPoints &&
                              p.aoPoints === device.aoPoints
                            );
                            return matchedIndex >= 0 ? device.presetConfigs[matchedIndex].name : '-';
                          })()}
                        </span>
                      ) : (
                        <span className="text-gray-500 text-xs">-</span>
                      )}
                    </td>
                    <td className="px-2 py-1 align-middle">
                      <div className="flex justify-center items-center gap-1">
                        {isValveDevice(device) ? (
                          <button
                            onClick={() => openModal(device)}
                            className="p-1 hover:bg-gray-600 text-gray-400 hover:text-white rounded transition-colors"
                            title="详细配置"
                          >
                            <Settings className="w-3 h-3" />
                          </button>
                        ) : (
                          <button
                            onClick={() => startEdit(device)}
                            className="p-1 hover:bg-gray-600 text-gray-400 hover:text-white rounded transition-colors"
                            title="编辑"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                        )}
                        {device.isCustom && (
                          <button
                            onClick={() => removeDeviceType(device.id)}
                            className="p-1 hover:bg-red-600 text-gray-400 hover:text-white rounded transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </>
                    )}
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-2 text-gray-400 text-xs space-y-0.5">
        <p>● 预设设备类型不可删除，可修改点数配置</p>
        <p>● 自定义设备类型可删除和修改</p>
        <p>● 点击 DI、DO、AI、AO 列的数字可查看该类型的点位名称和注释</p>
        <p>● 拖拽#列可调整设备优先级，影响IO详情表中点位分配顺序</p>
        <p>● 优先级调整会自动同步到设备接线配置</p>
        <p>● 点击重置恢复预设配置</p>
        <p>● VDB/VMB/VDP/VMP设备点击⚙图标打开详细配置</p>
      </div>

      {/* 阀门设备配置弹窗 */}
      {selectedDevice && (
        <ValveDeviceModal
          key={selectedDevice.id}
          device={selectedDevice}
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          onSave={handleModalSave}
        />
      )}

      {pointPreview && (
        <CustomDevicePointsModal
          isOpen
          readOnlyTitle={`${pointPreview.deviceName} · ${pointPreview.type} 点位详情`}
          diPoints={pointPreview.type === 'DI' ? pointPreview.points.length : 0}
          doPoints={pointPreview.type === 'DO' ? pointPreview.points.length : 0}
          aiPoints={pointPreview.type === 'AI' ? pointPreview.points.length : 0}
          aoPoints={pointPreview.type === 'AO' ? pointPreview.points.length : 0}
          existingCustomPoints={pointPreview.points}
          onCancel={() => {
            setPointPreview(null);
            previewTrigger.current?.focus();
          }}
        />
      )}

      {/* 自定义设备点位配置弹窗 */}
      <CustomDevicePointsModal
        isOpen={customPointsModalOpen}
        diPoints={editValues.diPoints || 0}
        doPoints={editValues.doPoints || 0}
        aiPoints={editValues.aiPoints || 0}
        aoPoints={editValues.aoPoints || 0}
        existingCustomPoints={(() => {
          if (!pendingEditId) return undefined;
          const dev = deviceTypes.find(d => d.id === pendingEditId);
          if (!dev) return undefined;

          // 如果已有保存的 customPoints，直接使用
          if (dev.customPoints && dev.customPoints.length > 0) return dev.customPoints;

          // 预设设备第一次修改：用 TagNameGenerator 生成默认点位，去掉设备名前缀
          if (!dev.isCustom) {
            const deviceName = dev.name; // 用设备类型名作为临时名称生成
            const defaultConfig = PRESET_DEVICE_TYPES.find(p => p.name === dev.name);
            if (defaultConfig) {
              // 对于 Panel，用当前编辑的勾选项生成对应的默认点位
              const configForGenerate = { ...defaultConfig };
              // 用当前编辑的点位数覆盖，确保下拉切换预设后生成正确的点位
              if (editValues) {
                configForGenerate.diPoints = editValues.diPoints ?? defaultConfig.diPoints;
                configForGenerate.doPoints = editValues.doPoints ?? defaultConfig.doPoints;
                configForGenerate.aiPoints = editValues.aiPoints ?? defaultConfig.aiPoints;
                configForGenerate.aoPoints = editValues.aoPoints ?? defaultConfig.aoPoints;
                configForGenerate.selectedPresetName = editValues.selectedPresetName;
              }
              if (dev.name === 'Panel' && editValues) {
                configForGenerate.secondPower = editValues.secondPower || null;
                configForGenerate.doorAlarm = editValues.doorAlarm || false;
                configForGenerate.tempAlarm = editValues.tempAlarm || false;
              }
              // 用配置生成点位
              const generated = generateDevicePoints(deviceName, configForGenerate);
              if (generated.length > 0) {
                // 去掉前缀（"设备名_名称" → "名称"）
                const prefix = deviceName + '_';
                return generated.map(p => ({
                  tagName: p.tagName.startsWith(prefix) ? p.tagName.substring(prefix.length) : p.tagName,
                  comment: p.comment.startsWith(prefix) ? p.comment.substring(prefix.length) : p.comment,
                  ioType: p.ioType,
                }));
              }
            }
          }

          return undefined;
        })()}
        onSave={handleCustomPointsSave}
        onCancel={handleCustomPointsCancel}
      />
    </div>
  );
};
