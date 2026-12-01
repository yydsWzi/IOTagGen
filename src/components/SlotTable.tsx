/**
 * PLC IO表生成系统 - 槽位配置表格组件
 * 
 * ===== 功能说明 =====
 * 用于配置每个站点的槽位信息，包括：
 * - 添加/删除槽位
 * - 设置模块类型（IM/DI/DO/AI/AO）
 * - 显示和编辑起始地址、结束地址
 * - 新电位组勾选（西门子PLC）
 * - 拖放排序
 * - 右键菜单（剪切/复制/粘贴）
 * - 地址冲突检测
 * 
 * ===== 地址输入交互 =====
 * - 点击起始地址输入框可手动修改
 * - 输入完成后按Enter键或点击其他位置提交
 * - 提交时自动检测地址冲突
 * - 冲突时显示自定义弹窗并恢复原值
 * - 自动去除前导零，支持完全退格清空
 * 
 * ===== ET200SP HA特殊处理 =====
 * - DO/AO模块显示两个地址输入框（Q区地址和I区地址）
 * - Q区地址使用startAddress字段
 * - I区地址使用endAddress字段
 * 
 * ===== Props =====
 * cabinetId: string - 盘柜ID
 * stationId: string - 站点ID
 * plcType: 'siemens' | 'ab' - PLC类型
 * slaveType: SlaveType - 从站类型
 */

import { Plus, Trash2, GripVertical, Copy, Scissors, Clipboard, Lock, LockOpen } from 'lucide-react';
import { useState, useRef, useEffect, useMemo } from 'react';
import { useConfigStore } from '../store/configStore';
import { isCommunicationModule, CabinetConfig, SlotConfig } from '../types';
import {
  findAllConflictsWithDetails,
  calculateHAModuleRanges,
  calculateStandardModuleRanges,
  MAX_ADDRESS,
  type AddressConflictParams,
  type AddressType,
} from '../export/tools/AddressConflictChecker';
import { ConflictAlert } from './ConflictAlert';
import { isImIpUnlocked } from '../export/tools/ImIpAddress';
import { getStationCommunication, getStationModuleTypes } from '../export/tools/StationCommunication';

interface SlotTableProps {
  cabinetId: string;
  stationId: string;
  stationName: string;
}

export const SlotTable = ({ cabinetId, stationId }: SlotTableProps) => {
  const { config, addSlot, removeSlot, updateSlotModuleType, updateSlotStartAddress, updateSlotQAddress, updateSlotIAddress, updateSlotNewPotentialGroup, moveSlot, copySlot, cutSlot, pasteSlot, clipboard } = useConfigStore();
  const updateStationAddress = useConfigStore((state) => state.updateStationAddress);
  const setImIpUnlocked = useConfigStore((state) => state.setImIpUnlocked);
  const communication = useMemo(() => getStationCommunication(config), [config]);
  const automaticIp = communication.protocol === 'profinet';
  const [ipDraft, setIpDraft] = useState<{ slotId: string; value: string } | null>(null);
  const [ipError, setIpError] = useState<{ slotId: string; message: string } | null>(null);
  useEffect(() => {
    setIpDraft(null);
    setIpError(null);
  }, [communication.protocol, config.id]);
  const cabinet = config.cabinets.find(c => c.id === cabinetId);
  const station = cabinet?.stations.find(s => s.id === stationId);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; slotId: string; cabinetId: string; stationId: string; index: number } | null>(null);
  const [editValues, setEditValues] = useState<Record<string, { q: string; i: string; single: string }>>({});
  const [conflictAlertOpen, setConflictAlertOpen] = useState(false);
  const [conflictData, setConflictData] = useState<{
    cabinetName: string;
    stationName: string;
    slotAName: string;
    slotBName: string;
    rangeAType: string;
    rangeAStart: number;
    rangeAEnd: number;
    rangeBType: string;
    rangeBStart: number;
    rangeBEnd: number;
  }[]>([]);
  const contextMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setEditValues({});
  }, [config.updatedAt]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
        setContextMenu(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    setEditValues({});
  }, [
    config.diStart,
    config.doStart,
    config.aiStart,
    config.aoStart,
    config.et200spHaDiStart,
    config.et200spHaDoIStart,
    config.et200spHaDoQStart,
    config.et200spHaAiStart,
    config.et200spHaAoIStart,
    config.et200spHaAoQStart,
  ]);

  if (!station) return null;

  const moduleTypes = getStationModuleTypes(config, communication.protocol);
  const isET200SPHA = config.slaveType === 'ET200SP-HA' || config.addressStrategy === 'et200sp-ha';
  const redundantInterfaceCount = station.slots.filter((slot) => slot.moduleType === 'IM').length;

  const handleAddressEditStart = (slotId: string, slot: typeof station.slots[0]) => {
    const formatAddr = (val: number) => val === 0 ? '' : String(val);
    setEditValues(prev => ({
      ...prev,
      [slotId]: {
        q: formatAddr(slot.startAddress),
        i: formatAddr(slot.iStartAddress),
        single: formatAddr(slot.startAddress),
      },
    }));
  };

  const handleAddressChange = (slotId: string, field: 'q' | 'i' | 'single', value: string) => {
    if (value !== '' && !/^\d+$/.test(value)) return;
    const trimmedValue = value.replace(/^0+(?=\d)/, '');
    setEditValues(prev => ({
      ...prev,
      [slotId]: {
        ...prev[slotId],
        [field]: trimmedValue,
      },
    }));
  };

  const handleAddressCommit = (slotId: string, slot: typeof station.slots[0], field: 'q' | 'i' | 'single') => {
    const editValue = editValues[slotId]?.[field];
    if (editValue === undefined) return;
    
    const numValue = editValue === '' ? 0 : parseInt(editValue, 10);
    if (isNaN(numValue) || numValue < 0) {
      setEditValues(prev => ({
        ...prev,
        [slotId]: {
          ...prev[slotId],
          [field]: '',
        },
      }));
      return;
    }

    // 如果输入值与原值相同，直接清除编辑状态，不做任何操作
    const isHA = config.addressStrategy === 'et200sp-ha';
    const isDOorAO = slot.moduleType === 'DO' || slot.moduleType === 'AO';
    
    let originalValue: number;
    if (isHA && isDOorAO) {
      originalValue = field === 'q' ? slot.startAddress : slot.iStartAddress;
    } else {
      originalValue = slot.startAddress;
    }
    
    if (numValue === originalValue) {
      // 值没有变化，清除编辑状态
      setEditValues(prev => {
        const newValues = { ...prev };
        if (newValues[slotId]) {
          delete newValues[slotId][field];
          if (Object.keys(newValues[slotId]).length === 0) {
            delete newValues[slotId];
          }
        }
        return newValues;
      });
      return;
    }

    const moduleSize = slot.moduleType === 'DI' ? config.diModuleSize
      : slot.moduleType === 'DO' ? config.doModuleSize
      : slot.moduleType === 'AI' ? config.aiModuleSize
      : config.aoModuleSize;
    const calculatedRanges = isHA
      ? calculateHAModuleRanges(
        slot.moduleType as AddressType,
        field === 'q' || field === 'single' ? numValue : slot.startAddress,
        moduleSize,
        field === 'i' ? numValue : slot.iStartAddress,
      )
      : calculateStandardModuleRanges(slot.moduleType as AddressType, numValue, moduleSize);
    const editedRange = field === 'i' ? calculatedRanges.diagnosticInput : calculatedRanges.primary;
    if (!editedRange || editedRange.end > MAX_ADDRESS) {
      alert(`地址范围不能超过 ${MAX_ADDRESS}，当前模块计算结束地址为 ${editedRange?.end ?? '无效'}`);
      setEditValues(prev => ({
        ...prev,
        [slotId]: { ...prev[slotId], [field]: String(originalValue) },
      }));
      return;
    }

    // 先模拟更新后的配置来检查是否会有冲突
    const simulatedCabinets = simulateAddressUpdate(config.cabinets, cabinetId, stationId, slotId, slot, numValue, field, isHA);
    
    const params: AddressConflictParams = {
      cabinets: simulatedCabinets,
      diModuleSize: config.diModuleSize,
      doModuleSize: config.doModuleSize,
      aiModuleSize: config.aiModuleSize,
      aoModuleSize: config.aoModuleSize,
      addressStrategy: config.addressStrategy,
    };
    const conflicts = findAllConflictsWithDetails(params);
    
    if (conflicts.length > 0) {
      // 有冲突，恢复输入框为原值，显示自定义弹窗
      setEditValues(prev => ({
        ...prev,
        [slotId]: {
          ...prev[slotId],
          [field]: originalValue === 0 ? '' : String(originalValue),
        },
      }));
      
      // 显示自定义冲突弹窗
      setConflictData(conflicts);
      setConflictAlertOpen(true);
      return;
    }
    
    // 没有冲突，执行实际更新
    if (isHA && isDOorAO) {
      if (field === 'q') {
        updateSlotQAddress(cabinetId, stationId, slotId, numValue);
      } else {
        updateSlotIAddress(cabinetId, stationId, slotId, numValue);
      }
    } else {
      updateSlotStartAddress(cabinetId, stationId, slotId, numValue);
    }
    
    // 清除editValues，让输入框显示store中的实际值
    setEditValues(prev => {
      const newValues = { ...prev };
      if (newValues[slotId]) {
        delete newValues[slotId][field];
        if (Object.keys(newValues[slotId]).length === 0) {
          delete newValues[slotId];
        }
      }
      return newValues;
    });
  };
  
  // 模拟地址更新后的配置，用于预检查冲突
  const simulateAddressUpdate = (
    cabinets: CabinetConfig[],
    cabinetId: string,
    stationId: string,
    slotId: string,
    slot: SlotConfig,
    newAddress: number,
    field: 'q' | 'i' | 'single',
    isHA: boolean
  ): CabinetConfig[] => {
    return cabinets.map(cabinet => {
      if (cabinet.id !== cabinetId) return cabinet;
      return {
        ...cabinet,
        stations: cabinet.stations.map(station => {
          if (station.id !== stationId) return station;
          return {
            ...station,
            slots: station.slots.map(s => {
              if (s.id !== slotId) return s;
              
              // 计算模拟的新地址
              const isDOorAO = slot.moduleType === 'DO' || slot.moduleType === 'AO';
              let newStartAddress = s.startAddress;
              let newEndAddress = s.endAddress;
              let newIStartAddress = s.iStartAddress;
              let newIEndAddress = s.iEndAddress;
              const moduleSize = slot.moduleType === 'DI' ? config.diModuleSize
                : slot.moduleType === 'DO' ? config.doModuleSize
                : slot.moduleType === 'AI' ? config.aiModuleSize
                : config.aoModuleSize;
              if (isHA && isDOorAO) {
                const ranges = calculateHAModuleRanges(
                  slot.moduleType as AddressType,
                  field === 'q' ? newAddress : s.startAddress,
                  moduleSize,
                  field === 'i' ? newAddress : s.iStartAddress,
                );
                newStartAddress = ranges.primary.start;
                newEndAddress = ranges.primary.end;
                newIStartAddress = ranges.diagnosticInput!.start;
                newIEndAddress = ranges.diagnosticInput!.end;
              } else {
                const ranges = isHA
                  ? calculateHAModuleRanges(slot.moduleType as AddressType, newAddress, moduleSize)
                  : calculateStandardModuleRanges(slot.moduleType as AddressType, newAddress, moduleSize);
                newStartAddress = ranges.primary.start;
                newEndAddress = ranges.primary.end;
              }
              
              return {
                ...s,
                startAddress: newStartAddress,
                endAddress: newEndAddress,
                iStartAddress: newIStartAddress,
                iEndAddress: newIEndAddress,
              };
            }),
          };
        }),
      };
    });
  };

  const handleAddSlot = () => {
    addSlot(cabinetId, stationId);
  };

  const handleRemoveSlot = (slotId: string) => {
    if (station.slots.length <= 1) return;
    removeSlot(cabinetId, stationId, slotId);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggingIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (index !== draggingIndex) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (e: React.DragEvent, toIndex: number) => {
    e.preventDefault();
    if (draggingIndex !== null && draggingIndex !== toIndex) {
      moveSlot(cabinetId, stationId, draggingIndex, toIndex);
    }
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const handleContextMenu = (e: React.MouseEvent, slotId: string, index: number) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, slotId, cabinetId, stationId, index });
  };

  const handleCopy = (cabinetId: string, stationId: string, slotId: string) => {
    copySlot(cabinetId, stationId, slotId);
    setContextMenu(null);
  };

  const handleCut = (cabinetId: string, stationId: string, slotId: string) => {
    cutSlot(cabinetId, stationId, slotId);
    setContextMenu(null);
  };

  const handlePaste = (cabinetId: string, stationId: string, index: number) => {
    pasteSlot(cabinetId, stationId, index);
    setContextMenu(null);
  };

  const getDisplaySlotNumber = (slot: typeof station.slots[0]) => {
    return slot.slotNumber;
  };

  const getDisplayModuleType = (slot: typeof station.slots[0], index: number) => {
    const moduleBaseType = isCommunicationModule(slot.moduleType) ? slot.moduleType : slot.moduleType;
    const count = station.slots.slice(0, index + 1).filter(s => {
      const sBaseType = isCommunicationModule(s.moduleType) ? s.moduleType : s.moduleType;
      return sBaseType === moduleBaseType;
    }).length;
    if (isCommunicationModule(slot.moduleType)) {
      return slot.moduleType;
    }
    return `${moduleBaseType}-${String(count).padStart(2, '0')}`;
  };

  const getDisplayEndAddress = (slot: typeof station.slots[0]) => {
    if (isCommunicationModule(slot.moduleType)) {
      return '--';
    }
    
    if ((slot.moduleType === 'DO' || slot.moduleType === 'AO') && isET200SPHA) {
      return `${slot.endAddress}、${slot.iEndAddress}`;
    }
    return slot.endAddress.toString();
  };

  return (
    <div className="p-3">
      {isET200SPHA && (
        <p className={`mb-2 text-xs ${redundantInterfaceCount > 2 ? 'text-red-300' : 'text-amber-300'}`}>
          {redundantInterfaceCount > 2
            ? 'ET200SP HA 每个站点最多配置两个 IM，请移除多余接口模块。'
            : 'ET200SP HA 冗余接口模块占用物理槽位 0 和 1，I/O 模块从槽位 2 开始；每个站点最多配置两个 IM。'}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-400">
              <th className="pb-2 font-medium w-8"></th>
              <th className="pb-2 font-medium">槽位号</th>
              {config.plcType !== 'ab' && (
                <>
                  <th className="pb-2 font-medium">新电位组</th>
                  {isET200SPHA ? (
                    <th className="pb-2 font-medium">起始地址(Q/I) / {communication.spec.field}</th>
                  ) : (
                    <th className="pb-2 font-medium">起始地址 / {communication.spec.field}</th>
                  )}
                </>
              )}
              {config.plcType === 'ab' && <th className="pb-2 font-medium">{communication.spec.field}</th>}
              <th className="pb-2 font-medium">模块类型</th>
              {config.plcType !== 'ab' && (
                isET200SPHA ? (
                  <th className="pb-2 font-medium">结束地址(Q/I)</th>
                ) : (
                  <th className="pb-2 font-medium">结束地址</th>
                )
              )}
              <th className="pb-2 font-medium w-10"></th>
            </tr>
          </thead>
          <tbody className="space-y-1">
            {station.slots.map((slot, index) => {
              const isCommModule = isCommunicationModule(slot.moduleType);
              const ipUnlocked = isImIpUnlocked(slot);
              const ipIssue = communication.issues.get(slot.id)
                ?? (ipError?.slotId === slot.id ? ipError.message : undefined);
              const communicationInput = isCommModule && (!automaticIp || slot.moduleType === 'IM') ? (
                <div className="flex items-center gap-1">
                  <input type="text" inputMode={communication.spec.range ? 'numeric' : 'decimal'} spellCheck={false}
                    readOnly={automaticIp && !ipUnlocked && communication.startSlotId !== slot.id}
                    aria-label={'槽位 ' + slot.slotNumber + ' ' + communication.spec.field}
                    aria-invalid={Boolean(ipIssue)}
                    placeholder={automaticIp && !ipUnlocked ? '自动分配' : '可留空'}
                    value={ipDraft?.slotId === slot.id ? ipDraft.value : (communication.addresses.get(slot.id) ?? '')}
                    onChange={(event) => {
                      setIpDraft({ slotId: slot.id, value: event.target.value });
                      setIpError(null);
                    }}
                    onBlur={(event) => {
                      if (ipDraft?.slotId !== slot.id) return;
                      const message = updateStationAddress(cabinetId, stationId, slot.id, event.target.value);
                      setIpError(message ? { slotId: slot.id, message } : null);
                      setIpDraft(null);
                    }}
                    onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                    className="w-28 bg-gray-500 border border-gray-400 rounded px-2 py-1 text-white text-sm focus:outline-none focus:border-orange-500 aria-invalid:border-red-400"
                  />
                  {automaticIp && (
                    <button type="button" aria-label={ipUnlocked ? '锁定并恢复自动分配' : '解锁并手动编辑 IP'}
                      title={ipUnlocked ? '锁定并恢复自动分配' : '解锁并手动编辑 IP'}
                      onClick={() => {
                        setIpDraft(null);
                        setIpError(null);
                        setImIpUnlocked(cabinetId, stationId, slot.id, !ipUnlocked);
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-gray-300 hover:bg-gray-600 hover:text-white">
                      {ipUnlocked ? <LockOpen size={14} /> : <Lock size={14} />}
                    </button>
                  )}
                  {ipIssue && <span role="alert" title={ipIssue} className="max-w-40 text-xs text-red-200">{ipIssue}</span>}
                </div>
              ) : <span className="text-gray-500">--</span>;
              return (
                <tr 
                  key={slot.id} 
                  className={`border-t border-gray-500 transition-all ${draggingIndex === index ? 'opacity-50' : ''} ${dragOverIndex === index ? 'ring-2 ring-orange-500 ring-inset' : ''}`}
                  onContextMenu={(e) => handleContextMenu(e, slot.id, index)}
                >
                  <td className="py-2">
                    <div 
                      draggable
                      onDragStart={(e) => handleDragStart(e, index)}
                      onDragOver={(e) => handleDragOver(e, index)}
                      onDrop={(e) => handleDrop(e, index)}
                      onDragEnd={handleDragEnd}
                      className="cursor-grab hover:text-gray-300"
                    >
                      <GripVertical className="w-4 h-4 text-gray-500 hover:text-gray-400" />
                    </div>
                  </td>
                  <td className="py-2 text-gray-300 font-mono">{getDisplaySlotNumber(slot)}</td>
                  {config.plcType !== 'ab' && (
                    <>
                      <td className="py-2">
                        {isCommModule ? (
                          <span className="text-gray-500">--</span>
                        ) : (
                          <input
                            type="checkbox"
                            checked={slot.newPotentialGroup}
                            onChange={(e) => updateSlotNewPotentialGroup(cabinetId, stationId, slot.id, e.target.checked)}
                            className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                          />
                        )}
                      </td>
                      <td className="py-2">
                        {isCommModule ? communicationInput : isET200SPHA && (slot.moduleType === 'DO' || slot.moduleType === 'AO') ? (
                          <div className="flex items-center gap-1">
                            <div className="flex flex-col">
                              <span className="text-xs text-gray-500">Q区</span>
                              <input
                                type="text"
                                value={editValues[slot.id]?.q ?? String(slot.startAddress)}
                                onChange={(e) => handleAddressChange(slot.id, 'q', e.target.value)}
                                onFocus={() => handleAddressEditStart(slot.id, slot)}
                                onBlur={() => handleAddressCommit(slot.id, slot, 'q')}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    handleAddressCommit(slot.id, slot, 'q');
                                  }
                                }}
                                className="w-16 bg-gray-500 border border-gray-400 rounded px-2 py-1 text-white text-sm focus:outline-none focus:border-orange-500"
                                inputMode="numeric"
                              />
                            </div>
                            <span className="text-gray-500 mx-1">、</span>
                            <div className="flex flex-col">
                              <span className="text-xs text-gray-500">I区</span>
                              <input
                                type="text"
                                value={editValues[slot.id]?.i ?? String(slot.iStartAddress)}
                                onChange={(e) => handleAddressChange(slot.id, 'i', e.target.value)}
                                onFocus={() => handleAddressEditStart(slot.id, slot)}
                                onBlur={() => handleAddressCommit(slot.id, slot, 'i')}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    handleAddressCommit(slot.id, slot, 'i');
                                  }
                                }}
                                className="w-16 bg-gray-500 border border-gray-400 rounded px-2 py-1 text-white text-sm focus:outline-none focus:border-orange-500"
                                inputMode="numeric"
                              />
                            </div>
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={editValues[slot.id]?.single ?? String(slot.startAddress)}
                            onChange={(e) => handleAddressChange(slot.id, 'single', e.target.value)}
                            onFocus={() => handleAddressEditStart(slot.id, slot)}
                            onBlur={() => handleAddressCommit(slot.id, slot, 'single')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                handleAddressCommit(slot.id, slot, 'single');
                              }
                            }}
                            className="w-16 bg-gray-500 border border-gray-400 rounded px-2 py-1 text-white text-sm focus:outline-none focus:border-orange-500"
                            inputMode="numeric"
                          />
                        )}
                      </td>
                    </>
                  )}
                  {config.plcType === 'ab' && <td className="py-2">{communicationInput}</td>}
                  <td className="py-2">
                    <select
                      value={slot.moduleType}
                      onChange={(e) => updateSlotModuleType(cabinetId, stationId, slot.id, e.target.value)}
                      className="bg-gray-500 border border-gray-400 rounded px-2 py-1 text-white text-sm focus:outline-none focus:border-orange-500"
                    >
                      {!moduleTypes.includes(slot.moduleType) && <option value={slot.moduleType} disabled>{slot.moduleType}（与当前配置不匹配）</option>}
                      {moduleTypes.map((type) => (
                        <option
                          key={type}
                          value={type}
                          disabled={isET200SPHA && type === 'IM' && slot.moduleType !== 'IM' && redundantInterfaceCount >= 2}
                        >
                          {type}
                        </option>
                      ))}
                    </select>
                    <span className="ml-2 text-gray-400 text-xs">
                      ({getDisplayModuleType(slot, index)})
                    </span>
                  </td>
                  {config.plcType !== 'ab' && (
                    <td className="py-2 text-gray-300 font-mono">
                      {isCommModule ? '--' : getDisplayEndAddress(slot)}
                    </td>
                  )}
                  <td className="py-2">
                    <button
                      onClick={() => handleRemoveSlot(slot.id)}
                      disabled={station.slots.length <= 1}
                      className="p-1 text-gray-400 hover:text-red-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button
        onClick={handleAddSlot}
        className="mt-2 flex items-center gap-1 text-blue-400 hover:text-blue-300 text-sm font-medium transition-colors"
      >
        <Plus className="w-4 h-4" />
        添加槽位
      </button>

      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed bg-gray-800 border border-gray-600 rounded-lg shadow-xl z-50 py-1 min-w-[120px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button
            onClick={() => handleCopy(contextMenu.cabinetId, contextMenu.stationId, contextMenu.slotId)}
            className="w-full flex items-center gap-2 px-3 py-2 text-gray-300 hover:bg-gray-700 text-sm transition-colors"
          >
            <Copy className="w-4 h-4" />
            复制
          </button>
          <button
            onClick={() => handleCut(contextMenu.cabinetId, contextMenu.stationId, contextMenu.slotId)}
            className="w-full flex items-center gap-2 px-3 py-2 text-gray-300 hover:bg-gray-700 text-sm transition-colors"
          >
            <Scissors className="w-4 h-4" />
            剪切
          </button>
          <div className="border-t border-gray-600 my-1" />
          <button
            onClick={() => handlePaste(contextMenu.cabinetId, contextMenu.stationId, contextMenu.index)}
            disabled={!clipboard || clipboard.type !== 'slot' || clipboard.plcId !== config.id
              || (isET200SPHA && clipboard.type === 'slot' && clipboard.data.moduleType === 'IM'
                && redundantInterfaceCount >= 2
                && !(clipboard.action === 'cut' && clipboard.cabinetId === cabinetId && clipboard.stationId === stationId))}
            className="w-full flex items-center gap-2 px-3 py-2 text-gray-300 hover:bg-gray-700 text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Clipboard className="w-4 h-4" />
            粘贴
          </button>
        </div>
      )}
      
      {/* 地址冲突弹窗 */}
      <ConflictAlert
        isOpen={conflictAlertOpen}
        title={`发现 ${conflictData.length} 处地址冲突`}
        conflicts={conflictData}
        onClose={() => setConflictAlertOpen(false)}
      />
    </div>
  );
};
