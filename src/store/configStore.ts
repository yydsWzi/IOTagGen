/**
 * PLC IO表生成系统 - Zustand状态管理
 * 
 * ===== 功能说明 =====
 * 使用Zustand管理全局状态，包括：
 * - 多PLC配置管理（configs数组）
 * - 当前PLC选择（config）
 * - 项目信息（projectInfo）
 * - 剪贴板状态（clipboard）
 * - 地址计算和更新方法
 * - 拖放排序方法
 * - 剪切/复制/粘贴方法
 * 
 * ===== 状态结构 =====
 * configs: PLCConfig[] - 所有PLC配置列表
 * config: PLCConfig - 当前选中的PLC配置
 * projectInfo: ProjectInfo - 项目信息（全局共享）
 * clipboard: ClipboardItem | null - 剪贴板内容
 * 
 * ===== 核心方法 =====
 * 地址管理：
 *   - updateSlotStartAddress: 更新槽位起始地址
 *   - updateSlotQAddress/updateSlotIAddress: 更新ET200SP HA的Q区/I区地址
 *   - recalculateAllAddresses: 重新计算所有地址
 *   - resetAddresses: 重置地址配置
 * 
 * 配置管理：
 *   - addConfig/removeConfig/selectConfig: PLC配置管理
 *   - addCabinet/removeCabinet: 盘柜管理
 *   - addStation/removeStation: 站点管理
 *   - addSlot/removeSlot: 槽位管理
 * 
 * 拖放操作：
 *   - moveCabinet/moveStation/moveSlot: 拖放排序
 * 
 * 剪贴板操作：
 *   - copyCabinet/cutCabinet/pasteCabinet: 盘柜剪贴板
 *   - copyStation/cutStation/pasteStation: 站点剪贴板
 *   - copySlot/cutSlot/pasteSlot: 槽位剪贴板
 */

import { create } from 'zustand';
import { PLCConfig, SlotConfig, StationConfig, CabinetConfig, DEFAULT_CONFIG, createDefaultSlot, createDefaultStation, createDefaultCabinet, MODULE_ADDRESS_INCREMENT, createDefaultConfig, getStationSlotNumbers, isCommunicationModule, DeviceTypeConfig, PRESET_DEVICE_TYPES, createDefaultDeviceType } from '../types';
import { FIRST_IM_HOST, getImIpAssignments, hasLegacyImSettings, isImIpUnlocked, migrateImSubnet, parseImIp } from '../export/tools/ImIpAddress';
import { getStationCommunication, getStationModuleTypes, getStationProtocol, parseManualStationAddress, STATION_PROTOCOLS } from '../export/tools/StationCommunication';
import type { StationProtocol } from '../types';
import {
  checkAddressConflict as checkConflict,
  calculateHAModuleRanges,
  calculateStandardModuleRanges,
  type AddressType,
} from '../export/tools/AddressConflictChecker';
import { findDuplicateCabinetNames, normalizeCabinetName } from '../export/template/WorkbookTemplateContract';

interface ProjectInfo {
  projectName: string;
}

type ClipboardItem =
  | {
      type: 'cabinet';
      action: 'copy' | 'cut';
      plcId: string;
      cabinetId?: string;
      stationId?: string;
      slotId?: string;
      data: CabinetConfig;
    }
  | {
      type: 'station';
      action: 'copy' | 'cut';
      plcId: string;
      cabinetId?: string;
      stationId?: string;
      slotId?: string;
      data: StationConfig;
    }
  | {
      type: 'slot';
      action: 'copy' | 'cut';
      plcId: string;
      cabinetId?: string;
      stationId?: string;
      slotId?: string;
      data: SlotConfig;
    };

interface ConfigStore {
  config: PLCConfig;
  configs: PLCConfig[];
  activeConfigId: string;
  projectInfo: ProjectInfo;
  isAllCollapsed: boolean;
  clipboard: ClipboardItem | null;
  deviceTypes: DeviceTypeConfig[];
  setAllCollapsed: (collapsed: boolean) => void;
  toggleAllCollapsed: () => void;
  setProjectInfoName: (name: string) => void;
  setPLCType: (type: 'siemens' | 'ab') => void;
  setPLCModel: (model: string) => void;
  setDiModuleSize: (size: number) => void;
  setDoModuleSize: (size: number) => void;
  setAiModuleSize: (size: number) => void;
  setAoModuleSize: (size: number) => void;
  setDiStart: (value: number) => void;
  setDoStart: (value: number) => void;
  setAiStart: (value: number) => void;
  setAoStart: (value: number) => void;
  setAddressStrategy: (strategy: 'standard' | 'et200sp-ha') => void;
  setEt200spHaDiStart: (value: number) => void;
  setEt200spHaDoIStart: (value: number) => void;
  setEt200spHaDoQStart: (value: number) => void;
  setEt200spHaAiStart: (value: number) => void;
  setEt200spHaAoIStart: (value: number) => void;
  setEt200spHaAoQStart: (value: number) => void;
  resetAddresses: () => void;
  updateImIpAddress: (cabinetId: string, stationId: string, slotId: string, value: string) => string | undefined;
  setImIpUnlocked: (cabinetId: string, stationId: string, slotId: string, unlocked: boolean) => void;
  setStationProtocol: (protocol: StationProtocol) => void;
  updateStationAddress: (cabinetId: string, stationId: string, slotId: string, value: string) => string | undefined;
  setDefaultFeature: (value: string) => void;
  setDefaultDevice: (value: string) => void;
  setDefaultEquipment: (value: string) => void;
  setDefaultLocation: (value: string) => void;
  addCabinet: () => void;
  removeCabinet: (cabinetId: string) => void;
  updateCabinetName: (cabinetId: string, name: string) => boolean;
  updateCabinetLocation: (cabinetId: string, location: string) => void;
  updateCabinetCPUOnly: (cabinetId: string, isCPUOnly: boolean) => void;
  setSlaveType: (slaveType: '1756' | '1794' | 'ET200SP' | 'ET200SP-HA' | 'ET200M') => void;
  moveCabinet: (fromIndex: number, toIndex: number) => void;
  copyCabinet: (cabinetId: string) => void;
  cutCabinet: (cabinetId: string) => void;
  pasteCabinet: (atIndex?: number) => void;
  addStation: (cabinetId: string) => void;
  removeStation: (cabinetId: string, stationId: string) => void;
  moveStationUp: (cabinetId: string, stationId: string) => void;
  moveStationDown: (cabinetId: string, stationId: string) => void;
  moveStation: (cabinetId: string, fromIndex: number, toIndex: number) => void;
  copyStation: (cabinetId: string, stationId: string) => void;
  cutStation: (cabinetId: string, stationId: string) => void;
  pasteStation: (cabinetId: string, atIndex?: number) => void;
  updateStationName: (cabinetId: string, stationId: string, name: string) => void;
  addSlot: (cabinetId: string, stationId: string) => void;
  removeSlot: (cabinetId: string, stationId: string, slotId: string) => void;
  moveSlot: (cabinetId: string, stationId: string, fromIndex: number, toIndex: number) => void;
  copySlot: (cabinetId: string, stationId: string, slotId: string) => void;
  cutSlot: (cabinetId: string, stationId: string, slotId: string) => void;
  pasteSlot: (cabinetId: string, stationId: string, atIndex?: number) => void;
  updateSlot: (cabinetId: string, stationId: string, slotId: string, updates: Partial<SlotConfig>) => void;
  updateSlotModuleType: (cabinetId: string, stationId: string, slotId: string, moduleType: string) => void;
  updateSlotStartAddress: (cabinetId: string, stationId: string, slotId: string, address: number) => void;
  updateSlotQAddress: (cabinetId: string, stationId: string, slotId: string, address: number) => void;
  updateSlotIAddress: (cabinetId: string, stationId: string, slotId: string, address: number) => void;
  updateSlotNewPotentialGroup: (cabinetId: string, stationId: string, slotId: string, newPotentialGroup: boolean) => void;
  checkAddressConflict: (cabinetId: string, stationId: string, slotId: string, addressType: 'DI' | 'DO' | 'AI' | 'AO', startAddress: number) => boolean;
  recalculateAllAddresses: () => void;
  reorderConfigs: (fromIndex: number, toIndex: number) => void;
  createNewConfig: (plcName?: string) => void;
  selectConfig: (configId: string) => void;
  saveConfigAs: (newName: string) => void;
  deleteConfig: (configId: string) => void;
  loadConfig: (config: PLCConfig, preserveAddresses?: boolean) => void;
  loadConfigs: (configs: PLCConfig[], preserveAddresses?: boolean) => void;
  resetConfig: () => void;
  saveToLocalStorage: () => void;
  loadFromLocalStorage: () => void;
  addDeviceType: (name: string) => void;
  insertDeviceType: (device: DeviceTypeConfig) => void;
  removeDeviceType: (deviceTypeId: string) => void;
  updateDeviceType: (deviceTypeId: string, updates: Partial<DeviceTypeConfig>) => void;
  moveDeviceType: (deviceTypeId: string, direction: 'up' | 'down') => void;
  reorderDeviceType: (fromIndex: number, toIndex: number) => void;
  resetDeviceTypes: () => void;
}

const generateNextSlotNumber = (slots: SlotConfig[]): number => {
  if (slots.length === 0) return 0;
  return Math.max(...slots.map(s => s.slotNumber)) + 1;
};

export const calculateAddressesForAllStations = (config: PLCConfig): PLCConfig => {
  const isET200SPHA = config.slaveType === 'ET200SP-HA' || config.addressStrategy === 'et200sp-ha';
  let diAddress = isET200SPHA ? config.et200spHaDiStart : config.diStart;
  let doAddress = isET200SPHA ? config.et200spHaDoIStart : config.doStart;
  let aiAddress = isET200SPHA ? config.et200spHaAiStart : config.aiStart;
  let aoAddress = isET200SPHA ? config.et200spHaAoIStart : config.aoStart;
  let doQAddress = isET200SPHA ? config.et200spHaDoQStart : 0;
  let aoQAddress = isET200SPHA ? config.et200spHaAoQStart : 512;

  const moduleSizes: Record<AddressType, number> = {
    DI: config.diModuleSize,
    DO: config.doModuleSize,
    AI: config.aiModuleSize,
    AO: config.aoModuleSize,
  };

  const newCabinets: CabinetConfig[] = config.cabinets.map(cabinet => {
    const newStations: StationConfig[] = cabinet.stations.map((station) => {
      // 通信模块固定在最前；其余模块严格保留用户配置/拖动后的顺序。
      const orderedSlots = [
        ...station.slots.filter(slot => isCommunicationModule(slot.moduleType)),
        ...station.slots.filter(slot => !isCommunicationModule(slot.moduleType)),
      ];
      const slotNumbers = getStationSlotNumbers(orderedSlots.map((slot) => slot.moduleType), isET200SPHA);
      const slotsWithNumbers = orderedSlots.map((slot, index) => ({
        ...slot,
        slotNumber: slotNumbers[index],
        ...(isCommunicationModule(slot.moduleType)
          ? { startAddress: 0, endAddress: 0, iStartAddress: 0, iEndAddress: 0 }
          : {}),
      }));

      const updatedSlots = slotsWithNumbers.map((slot) => {
        if (isCommunicationModule(slot.moduleType)) {
          return { ...slot, startAddress: 0, endAddress: 0, iStartAddress: 0, iEndAddress: 0 };
        }
        const moduleType = slot.moduleType as AddressType;
        const moduleSize = moduleSizes[moduleType];
        if (isET200SPHA) {
          const primaryStart = moduleType === 'DI' ? diAddress
            : moduleType === 'DO' ? doQAddress
            : moduleType === 'AI' ? aiAddress
            : aoQAddress;
          const diagnosticStart = moduleType === 'DO' ? doAddress
            : moduleType === 'AO' ? aoAddress
            : undefined;
          const ranges = calculateHAModuleRanges(moduleType, primaryStart, moduleSize, diagnosticStart);
          if (moduleType === 'DI') diAddress = ranges.primary.next;
          else if (moduleType === 'DO') {
            doQAddress = ranges.primary.next;
            doAddress = ranges.diagnosticInput!.next;
          } else if (moduleType === 'AI') aiAddress = ranges.primary.next;
          else {
            aoQAddress = ranges.primary.next;
            aoAddress = ranges.diagnosticInput!.next;
          }
          return {
            ...slot,
            startAddress: ranges.primary.start,
            endAddress: ranges.primary.end,
            iStartAddress: ranges.diagnosticInput?.start ?? 0,
            iEndAddress: ranges.diagnosticInput?.end ?? 0,
          };
        }

        const currentAddress = moduleType === 'DI' ? diAddress
          : moduleType === 'DO' ? doAddress
          : moduleType === 'AI' ? aiAddress
          : aoAddress;
        const ranges = calculateStandardModuleRanges(moduleType, currentAddress, moduleSize);
        if (moduleType === 'DI') diAddress = ranges.primary.next;
        else if (moduleType === 'DO') doAddress = ranges.primary.next;
        else if (moduleType === 'AI') aiAddress = ranges.primary.next;
        else aoAddress = ranges.primary.next;
        return {
          ...slot,
          startAddress: ranges.primary.start,
          endAddress: ranges.primary.end,
          iStartAddress: 0,
          iEndAddress: 0,
        };
      });

      return { ...station, slots: updatedSlots };
    });

    return { ...cabinet, stations: newStations };
  });

  return { ...config, cabinets: newCabinets };
};

const normalizeAddressModel = (config: PLCConfig): PLCConfig => {
  config = migrateImSubnet(config);
  const isET200SPHA = config.slaveType === 'ET200SP-HA' || config.addressStrategy === 'et200sp-ha';
  return {
    ...config,
    cabinets: config.cabinets.map((cabinet) => ({
      ...cabinet,
      stations: cabinet.stations.map((station) => {
        const orderedSlots = [
          ...station.slots.filter((slot) => isCommunicationModule(slot.moduleType)),
          ...station.slots.filter((slot) => !isCommunicationModule(slot.moduleType)),
        ];
        const slotNumbers = getStationSlotNumbers(
          orderedSlots.map((slot) => slot.moduleType),
          isET200SPHA,
        );

        return {
          ...station,
          slots: orderedSlots.map((slot, index) => {
            const legacyIStart = (slot as SlotConfig & { iStartAddress?: number }).iStartAddress;
            const legacyIEnd = (slot as SlotConfig & { iEndAddress?: number }).iEndAddress;
            if (isET200SPHA && (slot.moduleType === 'DO' || slot.moduleType === 'AO')) {
              if (legacyIStart === undefined || legacyIEnd === undefined) {
                const iStartAddress = slot.endAddress;
                const moduleSize = slot.moduleType === 'DO' ? config.doModuleSize : config.aoModuleSize;
                const ranges = calculateHAModuleRanges(slot.moduleType, slot.startAddress, moduleSize, iStartAddress);
                return {
                  ...slot,
                  slotNumber: slotNumbers[index],
                  endAddress: ranges.primary.end,
                  iStartAddress,
                  iEndAddress: ranges.diagnosticInput!.end,
                };
              }
              return {
                ...slot,
                slotNumber: slotNumbers[index],
                iStartAddress: legacyIStart,
                iEndAddress: legacyIEnd,
              };
            }
            return {
              ...slot,
              slotNumber: slotNumbers[index],
              iStartAddress: legacyIStart ?? 0,
              iEndAddress: legacyIEnd ?? 0,
            };
          }),
        };
      }),
    })),
  };
};

const STORAGE_KEY = 'plcConfigs';
const isValidAddress = (value: number): boolean => Number.isInteger(value) && value >= 0 && value <= 8192;

export const useConfigStore = create<ConfigStore>((set, get) => ({
  config: DEFAULT_CONFIG,
  configs: [DEFAULT_CONFIG],
  activeConfigId: DEFAULT_CONFIG.id,
  projectInfo: { projectName: 'CS-GMS-TEST' },
  isAllCollapsed: false,
  clipboard: null,
  deviceTypes: [...PRESET_DEVICE_TYPES],

  setAllCollapsed: (collapsed) => set({ isAllCollapsed: collapsed }),
  toggleAllCollapsed: () => set((state) => ({ isAllCollapsed: !state.isAllCollapsed })),

  setStationProtocol: (protocol) => set((state) => {
    if (STATION_PROTOCOLS[protocol].plcType !== state.config.plcType) return state;
    const config = { ...state.config, stationProtocol: protocol, updatedAt: Date.now() };
    return { config, configs: state.configs.map((item) => item.id === config.id ? config : item) };
  }),

  updateStationAddress: (cabinetId, stationId, slotId, raw) => {
    const current = get().config;
    const protocol = getStationProtocol(current);
    if (protocol === 'profinet') return get().updateImIpAddress(cabinetId, stationId, slotId, raw);
    const target = current.cabinets.find((cabinet) => cabinet.id === cabinetId && !cabinet.isCPUOnly)?.stations
      .find((station) => station.id === stationId)?.slots.find((slot) => slot.id === slotId);
    if (!target || !isCommunicationModule(target.moduleType)) return undefined;
    let value: string | number | undefined;
    try {
      value = parseManualStationAddress(protocol, raw);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    const patch = protocol === 'ethernet-ip' ? { imIpAddress: value as string | undefined } : { stationNumber: value as number | undefined };
    const cabinets = current.cabinets.map((cabinet) => cabinet.id !== cabinetId ? cabinet : {
      ...cabinet, stations: cabinet.stations.map((station) => station.id !== stationId ? station : {
        ...station, slots: station.slots.map((slot) => slot.id === slotId ? { ...slot, ...patch } : slot),
      }),
    });
    const config = { ...current, cabinets, updatedAt: Date.now() };
    const error = getStationCommunication(config).issues.get(slotId);
    if (error) return error;
    set((state) => ({ config, configs: state.configs.map((item) => item.id === config.id ? config : item) }));
    return undefined;
  },

  updateImIpAddress: (cabinetId, stationId, slotId, value) => {
    const current = get().config;
    const previous = getImIpAssignments(current);
    const target = current.cabinets.find((cabinet) => cabinet.id === cabinetId)?.stations
      .find((station) => station.id === stationId)?.slots.find((slot) => slot.id === slotId);
    if (target?.moduleType !== 'IM') return undefined;
    const isStart = !isImIpUnlocked(target) && previous.startSlotId === slotId;
    if (isStart) {
      const ip = parseImIp(value);
      if (ip === undefined || ip % 256 < FIRST_IM_HOST) return '请输入有效的 /24 起始 IP，主机号须为 3–254（.1 和 .2 为 CPU PN-IO 保留）。';
    }
    const cabinets = current.cabinets.map((cabinet) => cabinet.id !== cabinetId ? cabinet : ({
      ...cabinet, stations: cabinet.stations.map((station) => station.id !== stationId ? station : ({
        ...station, slots: station.slots.map((slot) => slot.id === slotId && slot.moduleType === 'IM' && isImIpUnlocked(slot)
          ? { ...slot, imIpUnlocked: true, imIpReserved: slot.imIpReserved ?? previous.automatic.get(slotId), imIpAddress: value.trim() || undefined } : slot),
      })),
    }));
    const config = { ...current, cabinets, ...(isStart ? { imIpStart: value.trim() } : {}), updatedAt: Date.now() };
    const issues = getImIpAssignments(config).issues;
    const error = issues.get(slotId) ?? [...issues].find(([id, message]) => previous.issues.get(id) !== message)?.[1];
    if (error) return error;
    set((state) => ({ config, configs: state.configs.map((item) => item.id === config.id ? config : item) }));
    return undefined;
  },

  setImIpUnlocked: (cabinetId, stationId, slotId, unlocked) => set((state) => {
    const current = state.config;
    const assignments = getImIpAssignments(current);
    const cabinets = current.cabinets.map((cabinet) => cabinet.id !== cabinetId ? cabinet : ({
      ...cabinet, stations: cabinet.stations.map((station) => station.id !== stationId ? station : ({
        ...station, slots: station.slots.map((slot) => slot.id === slotId && slot.moduleType === 'IM'
          ? { ...slot, imIpUnlocked: unlocked, imIpAddress: unlocked ? assignments.addresses.get(slotId) : undefined,
            imIpReserved: assignments.automatic.get(slotId) ?? slot.imIpReserved } : slot),
      })),
    }));
    const config = { ...current, cabinets, updatedAt: Date.now() };
    return { config, configs: state.configs.map((item) => item.id === config.id ? config : item) };
  }),

  setProjectInfoName: (name) => set((state) => {
    const updatedProjectInfo = { ...state.projectInfo, projectName: name };
    return { projectInfo: updatedProjectInfo };
  }),

  setPLCType: (type) => set((state) => {
    if (state.config.plcType === type) return state;
    const current = state.config;
    const isAbFamily = current.slaveType === '1756' || current.slaveType === '1794';
    const slaveType = type === 'ab' ? (isAbFamily ? current.slaveType : '1756') : (isAbFamily ? 'ET200SP' : current.slaveType);
    const config = normalizeAddressModel({
      ...current, plcType: type, slaveType, stationProtocol: undefined,
      addressStrategy: slaveType === 'ET200SP-HA' ? 'et200sp-ha' : 'standard', updatedAt: Date.now(),
    });
    return { config, configs: state.configs.map((item) => item.id === config.id ? config : item) };
  }),
  setPLCModel: (model) => set((state) => ({
    config: { ...state.config, plcModel: model, updatedAt: Date.now() },
    configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, plcModel: model, updatedAt: Date.now() } : c),
  })),
  setProjectName: (name) => set((state) => ({
    config: { ...state.config, projectName: name, updatedAt: Date.now() },
    configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, projectName: name, updatedAt: Date.now() } : c),
  })),
  setDiModuleSize: (size) => {
    set((state) => ({
      config: { ...state.config, diModuleSize: size, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, diModuleSize: size, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setDoModuleSize: (size) => {
    set((state) => ({
      config: { ...state.config, doModuleSize: size, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, doModuleSize: size, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setAiModuleSize: (size) => {
    set((state) => ({
      config: { ...state.config, aiModuleSize: size, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, aiModuleSize: size, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setAoModuleSize: (size) => {
    set((state) => ({
      config: { ...state.config, aoModuleSize: size, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, aoModuleSize: size, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setDiStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, diStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, diStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setDoStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, doStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, doStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setAiStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, aiStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, aiStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setAoStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, aoStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, aoStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setAddressStrategy: (strategy: 'standard' | 'et200sp-ha') => {
    set((state) => {
      const currentConfig = state.config;
      const newConfig: PLCConfig = {
        ...currentConfig,
        addressStrategy: strategy,
        et200spHaDiStart: strategy === 'et200sp-ha' ? (currentConfig.et200spHaDiStart ?? 0) : currentConfig.et200spHaDiStart,
        et200spHaDoIStart: strategy === 'et200sp-ha' ? (currentConfig.et200spHaDoIStart ?? 4000) : currentConfig.et200spHaDoIStart,
        et200spHaDoQStart: strategy === 'et200sp-ha' ? (currentConfig.et200spHaDoQStart ?? 0) : currentConfig.et200spHaDoQStart,
        et200spHaAiStart: strategy === 'et200sp-ha' ? (currentConfig.et200spHaAiStart ?? 512) : currentConfig.et200spHaAiStart,
        et200spHaAoIStart: strategy === 'et200sp-ha' ? (currentConfig.et200spHaAoIStart ?? 4500) : currentConfig.et200spHaAoIStart,
        et200spHaAoQStart: strategy === 'et200sp-ha' ? (currentConfig.et200spHaAoQStart ?? 512) : currentConfig.et200spHaAoQStart,
        updatedAt: Date.now(),
      };
      return {
        config: newConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? newConfig : c),
      };
    });
    get().recalculateAllAddresses();
  },
  setEt200spHaDiStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, et200spHaDiStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, et200spHaDiStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setEt200spHaDoIStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, et200spHaDoIStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, et200spHaDoIStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setEt200spHaDoQStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, et200spHaDoQStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, et200spHaDoQStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setEt200spHaAiStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, et200spHaAiStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, et200spHaAiStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setEt200spHaAoIStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, et200spHaAoIStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, et200spHaAoIStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  setEt200spHaAoQStart: (value: number) => {
    if (!isValidAddress(value)) return;
    set((state) => ({
      config: { ...state.config, et200spHaAoQStart: value, updatedAt: Date.now() },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, et200spHaAoQStart: value, updatedAt: Date.now() } : c),
    }));
    get().recalculateAllAddresses();
  },
  resetAddresses: () => {
    set((state) => {
      const isHA = state.config.addressStrategy === 'et200sp-ha';
      const updatedConfig = {
        ...state.config,
        diStart: 0,
        doStart: 0,
        aiStart: 512,
        aoStart: 512,
        et200spHaDiStart: 0,
        et200spHaDoIStart: 4000,
        et200spHaDoQStart: 0,
        et200spHaAiStart: 512,
        et200spHaAoIStart: 4500,
        et200spHaAoQStart: 512,
        updatedAt: Date.now(),
      };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
    get().recalculateAllAddresses();
  },
  resetEt200spHaAddresses: () => {
    set((state) => ({
      config: { 
        ...state.config, 
        et200spHaDiStart: 0,
        et200spHaDoIStart: 4000,
        et200spHaDoQStart: 0,
        et200spHaAiStart: 512,
        et200spHaAoIStart: 4500,
        et200spHaAoQStart: 512,
        updatedAt: Date.now() 
      },
      configs: state.configs.map(c => c.id === state.activeConfigId ? { 
        ...c, 
        et200spHaDiStart: 0,
        et200spHaDoIStart: 4000,
        et200spHaDoQStart: 0,
        et200spHaAiStart: 512,
        et200spHaAoIStart: 4500,
        et200spHaAoQStart: 512,
        updatedAt: Date.now() 
      } : c),
    }));
    get().recalculateAllAddresses();
  },
  setDefaultFeature: (value) => set((state) => ({
    config: { ...state.config, defaultFeature: value, updatedAt: Date.now() },
    configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, defaultFeature: value, updatedAt: Date.now() } : c),
  })),
  setDefaultDevice: (value) => set((state) => ({
    config: { ...state.config, defaultDevice: value, updatedAt: Date.now() },
    configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, defaultDevice: value, updatedAt: Date.now() } : c),
  })),
  setDefaultEquipment: (value) => set((state) => ({
    config: { ...state.config, defaultEquipment: value, updatedAt: Date.now() },
    configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, defaultEquipment: value, updatedAt: Date.now() } : c),
  })),
  setDefaultLocation: (value) => set((state) => ({
    config: { ...state.config, defaultLocation: value, updatedAt: Date.now() },
    configs: state.configs.map(c => c.id === state.activeConfigId ? { ...c, defaultLocation: value, updatedAt: Date.now() } : c),
  })),

  addCabinet: () => {
    const { config, configs, projectInfo } = get();
    const newCabinet = createDefaultCabinet(config.cabinets.length, projectInfo.projectName);
    const existingNames = new Set(configs.flatMap((plc) => plc.cabinets.map((cabinet) => normalizeCabinetName(cabinet.name))));
    const baseName = newCabinet.name;
    let suffix = 2;
    while (existingNames.has(normalizeCabinetName(newCabinet.name))) {
      newCabinet.name = `${baseName}-${suffix++}`;
    }
    const updatedConfig = { ...config, cabinets: [...config.cabinets, newCabinet], updatedAt: Date.now() };
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  removeCabinet: (cabinetId) => {
    const { config } = get();
    const updatedConfig = { ...config, cabinets: config.cabinets.filter(c => c.id !== cabinetId), updatedAt: Date.now() };
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  updateCabinetName: (cabinetId, name) => {
    const normalizedName = normalizeCabinetName(name);
    const activeConfigId = get().activeConfigId;
    const duplicate = get().configs.some((plc) => plc.cabinets.some(
      (cabinet) => !(plc.id === activeConfigId && cabinet.id === cabinetId)
        && normalizeCabinetName(cabinet.name) === normalizedName,
    ));
    if (normalizedName && duplicate) return false;
    set((state) => {
      const updateCabinet = (cabinets: CabinetConfig[]) =>
        cabinets.map(c => c.id === cabinetId ? { ...c, name } : c);
      const updatedConfig = { ...state.config, cabinets: updateCabinet(state.config.cabinets), updatedAt: Date.now() };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
    return true;
  },

  updateCabinetLocation: (cabinetId, location) => {
    set((state) => {
      const updateCabinet = (cabinets: CabinetConfig[]) =>
        cabinets.map(c => c.id === cabinetId ? { ...c, location } : c);
      const updatedConfig = { ...state.config, cabinets: updateCabinet(state.config.cabinets), updatedAt: Date.now() };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
  },

  updateCabinetCPUOnly: (cabinetId, isCPUOnly) => {
    set((state) => {
      const updateCabinet = (cabinets: CabinetConfig[]) =>
        cabinets.map(c => c.id === cabinetId ? { ...c, isCPUOnly } : c);
      const updatedConfig = { ...state.config, cabinets: updateCabinet(state.config.cabinets), updatedAt: Date.now() };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
  },

  setSlaveType: (slaveType) => {
    set((state) => {
      const isHA = slaveType === 'ET200SP-HA';
      const addressStrategy: 'standard' | 'et200sp-ha' = isHA ? 'et200sp-ha' : 'standard';
      
      const updatedConfig = { 
        ...state.config, 
        slaveType,
        addressStrategy,
        updatedAt: Date.now() 
      };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
    get().recalculateAllAddresses();
  },

  moveCabinet: (fromIndex, toIndex) => {
    const { config } = get();
    const newCabinets = [...config.cabinets];
    const [removed] = newCabinets.splice(fromIndex, 1);
    newCabinets.splice(toIndex, 0, removed);
    const updatedConfig = { ...config, cabinets: newCabinets, updatedAt: Date.now() };
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  copyCabinet: (cabinetId) => {
    const { config, activeConfigId } = get();
    const cabinet = config.cabinets.find(c => c.id === cabinetId);
    if (cabinet) {
      const copiedCabinet: CabinetConfig = JSON.parse(JSON.stringify(cabinet));
      copiedCabinet.id = `cabinet-${Date.now()}`;
      set((state) => ({
        clipboard: {
          type: 'cabinet',
          action: 'copy',
          plcId: activeConfigId,
          cabinetId,
          data: copiedCabinet,
        },
      }));
    }
  },

  cutCabinet: (cabinetId) => {
    const { config, activeConfigId } = get();
    const cabinet = config.cabinets.find(c => c.id === cabinetId);
    if (cabinet) {
      const cutCabinet: CabinetConfig = JSON.parse(JSON.stringify(cabinet));
      cutCabinet.id = `cabinet-${Date.now()}`;
      set((state) => ({
        clipboard: {
          type: 'cabinet',
          action: 'cut',
          plcId: activeConfigId,
          cabinetId,
          data: cutCabinet,
        },
      }));
    }
  },

  pasteCabinet: (atIndex) => {
    const { config, clipboard, activeConfigId } = get();
    if (!clipboard || clipboard.type !== 'cabinet') return;
    if (clipboard.plcId !== activeConfigId) return;

    const newCabinet: CabinetConfig = JSON.parse(JSON.stringify(clipboard.data)) as CabinetConfig;
    newCabinet.id = `cabinet-${Date.now()}`;
    newCabinet.stations = newCabinet.stations.map((s) => ({
      ...s,
      id: `station-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      slots: s.slots.map((sl) => ({
        ...sl,
        imIpAddress: clipboard.action === 'copy' ? undefined : sl.imIpAddress,
        imIpUnlocked: clipboard.action === 'copy' ? undefined : sl.imIpUnlocked,
        imIpReserved: clipboard.action === 'copy' ? undefined : sl.imIpReserved,
        stationNumber: clipboard.action === 'copy' ? undefined : sl.stationNumber,
        id: `slot-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      })),
    }));
    const sourceName = newCabinet.name.trim() || '盘柜';
    let suffix = 2;
    let candidateName = `${sourceName} 副本`;
    const existingNames = new Set(get().configs.flatMap((plc) => plc.cabinets.map((cabinet) => normalizeCabinetName(cabinet.name))));
    while (existingNames.has(normalizeCabinetName(candidateName))) {
      candidateName = `${sourceName} 副本 ${suffix++}`;
    }
    newCabinet.name = candidateName;

    const newIndex = atIndex !== undefined ? atIndex + 1 : config.cabinets.length;
    const newCabinets = [...config.cabinets];
    newCabinets.splice(newIndex, 0, newCabinet);

    const updatedConfig = { ...config, cabinets: newCabinets, updatedAt: Date.now() };
    const recalculated = calculateAddressesForAllStations(updatedConfig);

    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));

    if (clipboard.action === 'cut') {
      get().removeCabinet(clipboard.cabinetId!);
    }

    // 剪切操作：粘贴后清空剪贴板；复制操作：保留剪贴板可多次粘贴
    if (clipboard.action === 'cut') {
      set({ clipboard: null });
    }
  },

  addStation: (cabinetId) => {
    const { config } = get();
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        const newStation = createDefaultStation(cabinet.stations.length);
        return { ...cabinet, stations: [...cabinet.stations, newStation] };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  removeStation: (cabinetId, stationId) => {
    const { config } = get();
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        return { ...cabinet, stations: cabinet.stations.filter(s => s.id !== stationId) };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  moveStationUp: (cabinetId, stationId) => {
    const { config } = get();
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        const stations = [...cabinet.stations];
        const index = stations.findIndex(s => s.id === stationId);
        if (index > 0) {
          [stations[index - 1], stations[index]] = [stations[index], stations[index - 1]];
        }
        return { ...cabinet, stations };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  moveStationDown: (cabinetId, stationId) => {
    const { config } = get();
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        const stations = [...cabinet.stations];
        const index = stations.findIndex(s => s.id === stationId);
        if (index < stations.length - 1) {
          [stations[index], stations[index + 1]] = [stations[index + 1], stations[index]];
        }
        return { ...cabinet, stations };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  moveStation: (cabinetId, fromIndex, toIndex) => {
    const { config } = get();
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        const stations = [...cabinet.stations];
        const [removed] = stations.splice(fromIndex, 1);
        stations.splice(toIndex, 0, removed);
        return { ...cabinet, stations };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  copyStation: (cabinetId, stationId) => {
    const { config, activeConfigId } = get();
    const cabinet = config.cabinets.find(c => c.id === cabinetId);
    if (cabinet) {
      const station = cabinet.stations.find(s => s.id === stationId);
      if (station) {
        const copiedStation: StationConfig = JSON.parse(JSON.stringify(station));
        copiedStation.id = `station-${Date.now()}`;
        set((state) => ({
          clipboard: {
            type: 'station',
            action: 'copy',
            plcId: activeConfigId,
            cabinetId,
            stationId,
            data: copiedStation,
          },
        }));
      }
    }
  },

  cutStation: (cabinetId, stationId) => {
    const { config, activeConfigId } = get();
    const cabinet = config.cabinets.find(c => c.id === cabinetId);
    if (cabinet) {
      const station = cabinet.stations.find(s => s.id === stationId);
      if (station) {
        const cutStation: StationConfig = JSON.parse(JSON.stringify(station));
        cutStation.id = `station-${Date.now()}`;
        set((state) => ({
          clipboard: {
            type: 'station',
            action: 'cut',
            plcId: activeConfigId,
            cabinetId,
            stationId,
            data: cutStation,
          },
        }));
      }
    }
  },

  pasteStation: (cabinetId, atIndex) => {
    const { config, clipboard, activeConfigId } = get();
    if (!clipboard || clipboard.type !== 'station') return;
    if (clipboard.plcId !== activeConfigId) return;

    const cabinet = config.cabinets.find(c => c.id === cabinetId);
    if (!cabinet) return;

    const newStation: StationConfig = JSON.parse(JSON.stringify(clipboard.data)) as StationConfig;
    newStation.id = `station-${Date.now()}`;
    newStation.slots = newStation.slots.map((sl) => ({
      ...sl,
      imIpAddress: clipboard.action === 'copy' ? undefined : sl.imIpAddress,
      imIpUnlocked: clipboard.action === 'copy' ? undefined : sl.imIpUnlocked,
      imIpReserved: clipboard.action === 'copy' ? undefined : sl.imIpReserved,
      stationNumber: clipboard.action === 'copy' ? undefined : sl.stationNumber,
      id: `slot-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    }));

    const newIndex = atIndex !== undefined ? atIndex + 1 : cabinet.stations.length;

    let updatedConfig = { ...config, updatedAt: Date.now() };

    if (clipboard.action === 'cut') {
      updatedConfig.cabinets = updatedConfig.cabinets.map(c => {
        if (c.id === clipboard.cabinetId) {
          return { ...c, stations: c.stations.filter(s => s.id !== clipboard.stationId) };
        }
        return c;
      });
    }

    updatedConfig.cabinets = updatedConfig.cabinets.map(c => {
      if (c.id === cabinetId) {
        const stations = [...c.stations];
        stations.splice(newIndex, 0, newStation);
        return { ...c, stations };
      }
      return c;
    });

    const recalculated = calculateAddressesForAllStations(updatedConfig);

    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));

    set({ clipboard: null });
  },

  updateStationName: (cabinetId, stationId, name) => {
    set((state) => {
      const updateStation = (cabinets: CabinetConfig[]) =>
        cabinets.map(c => c.id === cabinetId
          ? { ...c, stations: c.stations.map(s => s.id === stationId ? { ...s, name } : s) }
          : c);
      const updatedConfig = { ...state.config, cabinets: updateStation(state.config.cabinets), updatedAt: Date.now() };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
  },

  addSlot: (cabinetId, stationId) => {
    const { config } = get();
    const moduleTypes = getStationModuleTypes(config);
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        return {
          ...cabinet,
          stations: cabinet.stations.map(station => {
            if (station.id === stationId) {
              const nextSlotNumber = generateNextSlotNumber(station.slots);
              const lastSlot = station.slots[station.slots.length - 1];
              const redundantInterfaceCount = station.slots.filter((slot) => slot.moduleType === 'IM').length;
              const isET200SPHA = config.slaveType === 'ET200SP-HA' || config.addressStrategy === 'et200sp-ha';
              const previousType = lastSlot?.moduleType;
              const maxImReached = isET200SPHA && redundantInterfaceCount >= 2 && previousType === 'IM';
              const defaultModuleType = previousType && moduleTypes.includes(previousType) && !maxImReached ? previousType : 'DI';
              const newSlot = createDefaultSlot(nextSlotNumber, defaultModuleType);
              return { ...station, slots: [...station.slots, newSlot] };
            }
            return station;
          }),
        };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  removeSlot: (cabinetId, stationId, slotId) => {
    const { config } = get();
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        return {
          ...cabinet,
          stations: cabinet.stations.map(station => {
            if (station.id === stationId) {
              return { ...station, slots: station.slots.filter(s => s.id !== slotId) };
            }
            return station;
          }),
        };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  moveSlot: (cabinetId, stationId, fromIndex, toIndex) => {
    const { config } = get();
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        return {
          ...cabinet,
          stations: cabinet.stations.map(station => {
            if (station.id === stationId) {
              const slots = [...station.slots];
              const [removed] = slots.splice(fromIndex, 1);
              slots.splice(toIndex, 0, removed);
              return { ...station, slots };
            }
            return station;
          }),
        };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  copySlot: (cabinetId, stationId, slotId) => {
    const { config, activeConfigId } = get();
    const cabinet = config.cabinets.find(c => c.id === cabinetId);
    if (cabinet) {
      const station = cabinet.stations.find(s => s.id === stationId);
      if (station) {
        const slot = station.slots.find(sl => sl.id === slotId);
        if (slot) {
          const copiedSlot: SlotConfig = JSON.parse(JSON.stringify(slot));
          copiedSlot.id = `slot-${Date.now()}`;
          set((state) => ({
            clipboard: {
              type: 'slot',
              action: 'copy',
              plcId: activeConfigId,
              cabinetId,
              stationId,
              slotId,
              data: copiedSlot,
            },
          }));
        }
      }
    }
  },

  cutSlot: (cabinetId, stationId, slotId) => {
    const { config, activeConfigId } = get();
    const cabinet = config.cabinets.find(c => c.id === cabinetId);
    if (cabinet) {
      const station = cabinet.stations.find(s => s.id === stationId);
      if (station) {
        const slot = station.slots.find(sl => sl.id === slotId);
        if (slot) {
          const cutSlot: SlotConfig = JSON.parse(JSON.stringify(slot));
          cutSlot.id = `slot-${Date.now()}`;
          set((state) => ({
            clipboard: {
              type: 'slot',
              action: 'cut',
              plcId: activeConfigId,
              cabinetId,
              stationId,
              slotId,
              data: cutSlot,
            },
          }));
        }
      }
    }
  },

  pasteSlot: (cabinetId, stationId, atIndex) => {
    const { config, clipboard, activeConfigId } = get();
    if (!clipboard || clipboard.type !== 'slot') return;
    if (clipboard.plcId !== activeConfigId) return;

    const cabinet = config.cabinets.find(c => c.id === cabinetId);
    if (!cabinet) return;

    const station = cabinet.stations.find(s => s.id === stationId);
    if (!station) return;

    const newSlot: SlotConfig = JSON.parse(JSON.stringify(clipboard.data)) as SlotConfig;
    if (clipboard.action === 'copy' && !getStationModuleTypes(config).includes(newSlot.moduleType)) return;
    if (clipboard.action === 'copy') {
      newSlot.imIpAddress = undefined;
      newSlot.imIpUnlocked = undefined;
      newSlot.imIpReserved = undefined;
      newSlot.stationNumber = undefined;
    }
    const isET200SPHA = config.slaveType === 'ET200SP-HA' || config.addressStrategy === 'et200sp-ha';
    const movingIMWithinStation = clipboard.action === 'cut'
      && clipboard.data.moduleType === 'IM'
      && clipboard.cabinetId === cabinetId
      && clipboard.stationId === stationId;
    const existingIMCount = station.slots.filter((slot) => slot.moduleType === 'IM').length - Number(movingIMWithinStation);
    if (isET200SPHA && newSlot.moduleType === 'IM' && existingIMCount >= 2) return;
    newSlot.id = `slot-${Date.now()}`;

    const newIndex = atIndex !== undefined ? atIndex + 1 : station.slots.length;

    let updatedConfig = { ...config, updatedAt: Date.now() };

    if (clipboard.action === 'cut') {
      updatedConfig.cabinets = updatedConfig.cabinets.map(c => {
        if (c.id === clipboard.cabinetId) {
          return {
            ...c,
            stations: c.stations.map(s => {
              if (s.id === clipboard.stationId) {
                return { ...s, slots: s.slots.filter(sl => sl.id !== clipboard.slotId) };
              }
              return s;
            }),
          };
        }
        return c;
      });
    }

    updatedConfig.cabinets = updatedConfig.cabinets.map(c => {
      if (c.id === cabinetId) {
        return {
          ...c,
          stations: c.stations.map(s => {
            if (s.id === stationId) {
              const slots = [...s.slots];
              slots.splice(newIndex, 0, newSlot);
              return { ...s, slots };
            }
            return s;
          }),
        };
      }
      return c;
    });

    const recalculated = calculateAddressesForAllStations(updatedConfig);

    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));

    set({ clipboard: null });
  },

  updateSlot: (cabinetId, stationId, slotId, updates) => {
    const { config } = get();
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        return {
          ...cabinet,
          stations: cabinet.stations.map(station => {
            if (station.id === stationId) {
              return {
                ...station,
                slots: station.slots.map(slot => slot.id === slotId ? { ...slot, ...updates } : slot),
              };
            }
            return station;
          }),
        };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  updateSlotModuleType: (cabinetId, stationId, slotId, moduleType) => {
    const { config } = get();
    if (!getStationModuleTypes(config).includes(moduleType)) return;
    const targetStation = config.cabinets.find((cabinet) => cabinet.id === cabinetId)?.stations.find((station) => station.id === stationId);
    const targetSlot = targetStation?.slots.find((slot) => slot.id === slotId);
    const redundantInterfaceCount = targetStation?.slots.filter((slot) => slot.moduleType === 'IM').length || 0;
    const isET200SPHA = config.slaveType === 'ET200SP-HA' || config.addressStrategy === 'et200sp-ha';
    if (isET200SPHA && moduleType === 'IM' && targetSlot?.moduleType !== 'IM'
      && redundantInterfaceCount >= 2) return;
    let updatedConfig = { ...config, updatedAt: Date.now() };
    updatedConfig.cabinets = updatedConfig.cabinets.map(cabinet => {
      if (cabinet.id === cabinetId) {
        return {
          ...cabinet,
          stations: cabinet.stations.map(station => {
            if (station.id === stationId) {
              return {
                ...station,
                slots: station.slots.map(slot => slot.id === slotId ? { ...slot, moduleType } : slot),
              };
            }
            return station;
          }),
        };
      }
      return cabinet;
    });
    const recalculated = calculateAddressesForAllStations(updatedConfig);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  updateSlotStartAddress: (cabinetId, stationId, slotId, address) => {
    set((state) => {
      const updateSlot = (cabinets: CabinetConfig[]) =>
        cabinets.map(cabinet => {
          if (cabinet.id === cabinetId) {
            return {
              ...cabinet,
              stations: cabinet.stations.map(station => {
                if (station.id === stationId) {
                  return {
                    ...station,
                    slots: station.slots.map(slot =>
                      slot.id === slotId
                        ? {
                            ...slot,
                            startAddress: address,
                            endAddress: (state.config.addressStrategy === 'et200sp-ha'
                              ? calculateHAModuleRanges(
                                slot.moduleType as AddressType,
                                address,
                                slot.moduleType === 'DI' ? state.config.diModuleSize : slot.moduleType === 'DO' ? state.config.doModuleSize : slot.moduleType === 'AO' ? state.config.aoModuleSize : state.config.aiModuleSize,
                                slot.iStartAddress,
                              )
                              : calculateStandardModuleRanges(
                                slot.moduleType as AddressType,
                                address,
                                slot.moduleType === 'DI' ? state.config.diModuleSize : slot.moduleType === 'DO' ? state.config.doModuleSize : slot.moduleType === 'AO' ? state.config.aoModuleSize : state.config.aiModuleSize,
                              )
                            ).primary.end,
                          }
                        : slot
                    ),
                  };
                }
                return station;
              }),
            };
          }
          return cabinet;
        });
      const updatedConfig = { ...state.config, cabinets: updateSlot(state.config.cabinets), updatedAt: Date.now() };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
  },

  updateSlotQAddress: (cabinetId, stationId, slotId, address) => {
    set((state) => {
      const updateSlot = (cabinets: CabinetConfig[]) =>
        cabinets.map(cabinet => {
          if (cabinet.id === cabinetId) {
            return {
              ...cabinet,
              stations: cabinet.stations.map(station => {
                if (station.id === stationId) {
                  return {
                    ...station,
                    slots: station.slots.map(slot =>
                      slot.id === slotId
                        ? {
                          ...slot,
                          startAddress: address,
                          endAddress: (state.config.addressStrategy === 'et200sp-ha'
                            ? calculateHAModuleRanges(slot.moduleType as AddressType, address, slot.moduleType === 'DO' ? state.config.doModuleSize : state.config.aoModuleSize, slot.iStartAddress)
                            : calculateStandardModuleRanges(slot.moduleType as AddressType, address, slot.moduleType === 'DO' ? state.config.doModuleSize : state.config.aoModuleSize)
                          ).primary.end,
                        }
                        : slot
                    ),
                  };
                }
                return station;
              }),
            };
          }
          return cabinet;
        });
      const updatedConfig = { ...state.config, cabinets: updateSlot(state.config.cabinets), updatedAt: Date.now() };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
  },

  updateSlotIAddress: (cabinetId, stationId, slotId, address) => {
    set((state) => {
      const updateSlot = (cabinets: CabinetConfig[]) =>
        cabinets.map(cabinet => {
          if (cabinet.id === cabinetId) {
            return {
              ...cabinet,
              stations: cabinet.stations.map(station => {
                if (station.id === stationId) {
                  return {
                    ...station,
                    slots: station.slots.map(slot =>
                      slot.id === slotId
                        ? {
                          ...slot,
                          iStartAddress: address,
                          iEndAddress: (state.config.addressStrategy === 'et200sp-ha'
                            ? calculateHAModuleRanges(slot.moduleType as AddressType, slot.startAddress, slot.moduleType === 'DO' ? state.config.doModuleSize : state.config.aoModuleSize, address)
                            : { primary: { end: slot.endAddress } }
                          ).diagnosticInput?.end ?? slot.endAddress,
                        }
                        : slot
                    ),
                  };
                }
                return station;
              }),
            };
          }
          return cabinet;
        });
      const updatedConfig = { ...state.config, cabinets: updateSlot(state.config.cabinets), updatedAt: Date.now() };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
  },

  updateSlotNewPotentialGroup: (cabinetId, stationId, slotId, newPotentialGroup) => {
    set((state) => {
      const updateSlot = (cabinets: CabinetConfig[]) =>
        cabinets.map(cabinet => {
          if (cabinet.id === cabinetId) {
            return {
              ...cabinet,
              stations: cabinet.stations.map(station => {
                if (station.id === stationId) {
                  return {
                    ...station,
                    slots: station.slots.map(slot =>
                      slot.id === slotId
                        ? { ...slot, newPotentialGroup }
                        : slot
                    ),
                  };
                }
                return station;
              }),
            };
          }
          return cabinet;
        });
      const updatedConfig = { ...state.config, cabinets: updateSlot(state.config.cabinets), updatedAt: Date.now() };
      return {
        config: updatedConfig,
        configs: state.configs.map(c => c.id === state.activeConfigId ? updatedConfig : c),
      };
    });
  },

  checkAddressConflict: (cabinetId, stationId, slotId, addressType, startAddress) => {
    const { config } = get();
    
    return checkConflict({
      cabinets: config.cabinets,
      diModuleSize: config.diModuleSize,
      doModuleSize: config.doModuleSize,
      aiModuleSize: config.aiModuleSize,
      aoModuleSize: config.aoModuleSize,
      addressStrategy: config.addressStrategy,
      currentSlotId: slotId,
      targetAddressType: addressType,
      targetStartAddress: startAddress,
    });
  },

  recalculateAllAddresses: () => {
    const { config } = get();
    const recalculated = calculateAddressesForAllStations(config);
    set((state) => ({
      config: recalculated,
      configs: state.configs.map(c => c.id === state.activeConfigId ? recalculated : c),
    }));
  },

  reorderConfigs: (fromIndex, toIndex) => {
    set((state) => {
      const newConfigs = [...state.configs];
      const [removed] = newConfigs.splice(fromIndex, 1);
      newConfigs.splice(toIndex, 0, removed);
      return { configs: newConfigs };
    });
  },

  createNewConfig: (plcName) => {
    const state = get();
    const projectName = state.projectInfo.projectName;
    const plcIndex = state.configs.length;
    const newConfig: PLCConfig = {
      ...createDefaultConfig(projectName),
      id: `config-${Date.now()}`,
      plcModel: plcName || `PLC${plcIndex + 1}`,
      slaveType: 'ET200SP',
      cabinets: plcIndex === 0 ? [createDefaultCabinet(0, projectName)] : [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    set((state) => ({
      config: newConfig,
      configs: [...state.configs, newConfig],
      activeConfigId: newConfig.id,
    }));
  },

  selectConfig: (configId) => {
    const { configs } = get();
    const config = configs.find(c => c.id === configId);
    if (config) {
      set({ config, activeConfigId: configId });
    }
  },

  saveConfigAs: (newName) => {
    const { config } = get();
    const newConfig = { ...config, id: `config-${Date.now()}`, projectName: newName, createdAt: Date.now(), updatedAt: Date.now() };
    set((state) => ({
      config: newConfig,
      configs: [...state.configs, newConfig],
      activeConfigId: newConfig.id,
    }));
  },

  deleteConfig: (configId) => {
    set((state) => {
      const configs = state.configs.filter(c => c.id !== configId);
      if (state.activeConfigId === configId) {
        const newActive = configs[0] || createDefaultConfig();
        return {
          config: newActive,
          configs: configs.length > 0 ? configs : [newActive],
          activeConfigId: newActive.id,
        };
      }
      return { configs };
    });
  },

  loadConfig: (config, preserveAddresses = false) => {
    const normalizedConfig = normalizeAddressModel(config);
    const finalConfig = preserveAddresses ? normalizedConfig : calculateAddressesForAllStations(normalizedConfig);
    set((state) => ({
      ...(() => {
        const nextConfigs = [...state.configs.filter(c => c.id !== config.id), finalConfig];
        const duplicates = findDuplicateCabinetNames(nextConfigs);
        if (duplicates.length > 0) {
          throw new Error(`多个 PLC 中的盘柜名称不能重复：${duplicates.join('、')}`);
        }
        return { config: finalConfig, configs: nextConfigs, activeConfigId: config.id };
      })(),
    }));
  },

  loadConfigs: (configs, preserveAddresses = false) => {
    if (configs.length === 0) return;
    const duplicates = findDuplicateCabinetNames(configs);
    if (duplicates.length > 0) {
      throw new Error(`多个 PLC 中的盘柜名称不能重复：${duplicates.join('、')}`);
    }
    const finalConfigs = configs.map((config) => {
      const normalizedConfig = normalizeAddressModel(config);
      return preserveAddresses ? normalizedConfig : calculateAddressesForAllStations(normalizedConfig);
    });
    set({
      config: finalConfigs[0],
      configs: finalConfigs,
      activeConfigId: finalConfigs[0].id,
    });
  },

  resetConfig: () => {
    const newConfig = {
      ...createDefaultConfig(),
      cabinets: [createDefaultCabinet(0, 'CS-GMS-TEST')],
    };
    set({ 
      config: newConfig, 
      configs: [newConfig], 
      activeConfigId: newConfig.id,
      projectInfo: { projectName: 'CS-GMS-TEST' },
    });
  },

  saveToLocalStorage: () => {
    const { configs, projectInfo, deviceTypes } = get();
    const dataToSave = { configs, projectInfo, deviceTypes };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dataToSave));
  },

  loadFromLocalStorage: () => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
      const data = JSON.parse(saved);
        const savedConfigs = data.configs as PLCConfig[];
        const projectInfo = data.projectInfo as { projectName: string };
        
        if (savedConfigs && savedConfigs.length > 0) {
          const defaultConfigTemplate = createDefaultConfig();
          const recalculatedConfigs = savedConfigs.map(savedConfig => {
            const mergedConfig = normalizeAddressModel({ ...defaultConfigTemplate, ...savedConfig, cabinets: savedConfig.cabinets || [] });
            mergedConfig.updatedAt = Date.now();
            return calculateAddressesForAllStations(mergedConfig);
          });
          const activeConfig = recalculatedConfigs[0];
          set({
            config: activeConfig,
            configs: recalculatedConfigs,
            activeConfigId: activeConfig.id,
            projectInfo: projectInfo || { projectName: 'CS-GMS-TEST' },
            deviceTypes: (data.deviceTypes || []).map((dt: DeviceTypeConfig) => {
              // 预设设备：同步最新的 presetConfigs，确保代码新增的预设能自动生效
              const preset = PRESET_DEVICE_TYPES.find(p => p.id === dt.id);
              if (preset) {
                return { ...dt, presetConfigs: preset.presetConfigs };
              }
              return dt;
            }),
          });
          if (savedConfigs.some(hasLegacyImSettings)) {
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, configs: recalculatedConfigs }));
            } catch (error) {
              console.warn('无法保存单子网迁移后的配置', error);
            }
          }
        } else {
          const defaultConfig = {
            ...createDefaultConfig(),
            cabinets: [createDefaultCabinet(0, 'CS-GMS-TEST')],
          };
          set({ 
            config: defaultConfig, 
            configs: [defaultConfig], 
            activeConfigId: defaultConfig.id,
            projectInfo: projectInfo || { projectName: 'CS-GMS-TEST' },
          });
        }
      } catch {
        console.error('Failed to load configs from localStorage');
        const defaultConfig = {
          ...createDefaultConfig(),
          cabinets: [createDefaultCabinet(0, 'CS-GMS-TEST')],
        };
        set({ 
          config: defaultConfig, 
          configs: [defaultConfig], 
          activeConfigId: defaultConfig.id,
          projectInfo: { projectName: 'CS-GMS-TEST' },
        });
      }
    } else {
      const defaultConfig = {
        ...createDefaultConfig(),
        cabinets: [createDefaultCabinet(0, 'CS-GMS-TEST')],
      };
      set({ 
        config: defaultConfig, 
        configs: [defaultConfig], 
        activeConfigId: defaultConfig.id,
        projectInfo: { projectName: 'CS-GMS-TEST' },
      });
    }
  },

  addDeviceType: (name) => set((state) => ({
    deviceTypes: [...state.deviceTypes, createDefaultDeviceType(name)],
  })),

  insertDeviceType: (device) => set((state) => ({
    deviceTypes: [...state.deviceTypes, device],
  })),

  removeDeviceType: (deviceTypeId) => set((state) => ({
    deviceTypes: state.deviceTypes.filter(d => d.id !== deviceTypeId),
  })),

  updateDeviceType: (deviceTypeId, updates) => set((state) => ({
    deviceTypes: state.deviceTypes.map(d =>
      d.id === deviceTypeId ? { ...d, ...updates } : d
    ),
  })),

  moveDeviceType: (deviceTypeId, direction) => set((state) => {
    const idx = state.deviceTypes.findIndex(d => d.id === deviceTypeId);
    if (idx < 0) return state;
    const newIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (newIdx < 0 || newIdx >= state.deviceTypes.length) return state;
    const newTypes = [...state.deviceTypes];
    [newTypes[idx], newTypes[newIdx]] = [newTypes[newIdx], newTypes[idx]];
    return { deviceTypes: newTypes };
  }),

  reorderDeviceType: (fromIndex, toIndex) => set((state) => {
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= state.deviceTypes.length || toIndex >= state.deviceTypes.length) return state;
    const newTypes = [...state.deviceTypes];
    const [moved] = newTypes.splice(fromIndex, 1);
    newTypes.splice(toIndex, 0, moved);
    return { deviceTypes: newTypes };
  }),

  resetDeviceTypes: () => set({ deviceTypes: [...PRESET_DEVICE_TYPES] }),
}));
