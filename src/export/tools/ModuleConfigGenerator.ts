/**
 * 模块配置生成器（基于旧 IO 表）
 *
 * ===== 功能说明 =====
 * 1. 解析已有 IO 详情 Excel，统计每个盘柜各 IO 类型的已占用点位。
 * 2. 导入新增设备后，基于设备类型配置计算每个盘柜所需的 DI/DO/AI/AO 点位。
 * 3. 根据当前 PLC 配置的模块大小，生成补齐到整数模块的盘柜/站点/槽位配置。
 * 4. 生成新的模块配置后，可继续基于旧表占用位图为新增设备分配点位并导出 IO 表。
 */

import * as XLSX from 'xlsx-js-style';
import type { PLCConfig, DeviceTypeConfig, CabinetConfig, StationConfig, SlotConfig, AddressCalculator } from '../../types';
import { createDefaultSlot, isCommunicationModule, getAddressCalculator } from '../../types';
import type { ParsedCabinet, ParsedSlot } from './IOSheetParser';
import { generateDevicePoints } from './TagNameGenerator';
import { parseOccupiedRowsFromSheet, type OccupiedRowMap, type ExistingSheetData, type CabinetPointUsage, type ParsedConfigFromSheet } from './IOSheetParser';
import { DeviceInfoImporter } from './DeviceInfoImporter';
import type { ImportedDevice, CabinetPointRequirement } from '../../types/import';
import { generateWorkbooksWithDeviceData, exportWorkbook } from '../index';
import { calculateHAModuleRanges, calculateStandardModuleRanges } from './AddressConflictChecker';
import { IO_DETAIL_COLUMNS } from '../template/WorkbookTemplateContract';
import { getDefaultStationAdapter, getStationCommunication, getStationProtocol } from './StationCommunication';
import { getFirstImAddress, migrateImSubnet } from './ImIpAddress';

const normalizeCabinetName = (name: string): string => {
  return name
    .trim()
    .toLowerCase()
    .replace(/-/g, '_')
    .replace(/_+/g, '_');
};

const IO_TYPES: ('DI' | 'DO' | 'AI' | 'AO')[] = ['DI', 'DO', 'AI', 'AO'];

export interface ModuleTypePlan {
  occupied: number;
  required: number;
  total: number;
  modules: number;
}

export interface CabinetModulePlan {
  cabinetName: string;
  DI: ModuleTypePlan;
  DO: ModuleTypePlan;
  AI: ModuleTypePlan;
  AO: ModuleTypePlan;
}

export interface ModuleGenerationPlan {
  config: PLCConfig;
  preview: CabinetModulePlan[];
}

export interface MultiPLCModuleGenerationPlan {
  configs: PLCConfig[];
  preview: CabinetModulePlan[];
}

export interface ParseOldIOResult {
  occupiedMap: OccupiedRowMap;
  existingData: ExistingSheetData;
  validation: any;
  emptyPoints: any;
  pointUsage: CabinetPointUsage;
  allCabinetNames: string[];
  parsedConfig: ParsedConfigFromSheet | null;
}

export class ModuleConfigGenerator {
  private currentConfig: PLCConfig;
  private currentConfigs: PLCConfig[];
  private deviceTypes: DeviceTypeConfig[];
  private parsedConfig: ParsedConfigFromSheet | null = null;

  constructor(
    currentConfig: PLCConfig,
    deviceTypes: DeviceTypeConfig[],
    currentConfigs: PLCConfig[] = [currentConfig],
    parsedConfig: ParsedConfigFromSheet | null = null,
  ) {
    this.currentConfig = currentConfig;
    this.currentConfigs = currentConfigs;
    this.deviceTypes = deviceTypes;
    this.parsedConfig = parsedConfig;
  }

  /**
   * 解析旧 IO 详情表，返回占用位图、点位统计等信息。
   */
  parseOldIOSheet(workbook: XLSX.WorkBook, fileName: string): ParseOldIOResult {
    const result = parseOccupiedRowsFromSheet(workbook, fileName, this.currentConfigs, this.currentConfig.diModuleSize);
    this.parsedConfig = result.parsedConfig;
    return result;
  }

  /** 判断旧表解析出的模块结构是否与当前配置完全一致。 */
  isParsedConfigEquivalentToCurrent(): boolean {
    const parsed = this.parsedConfig;
    if (!parsed) return false;
    if (parsed.plcInfo?.slaveType && parsed.plcInfo.slaveType !== this.currentConfig.slaveType) return false;
    const communication = getStationCommunication(this.currentConfig);
    if (parsed.plcInfo.stationProtocol && parsed.plcInfo.stationProtocol !== communication.protocol) return false;
    if (parsed.moduleSizes.DI !== this.currentConfig.diModuleSize
      || parsed.moduleSizes.DO !== this.currentConfig.doModuleSize
      || parsed.moduleSizes.AI !== this.currentConfig.aiModuleSize
      || parsed.moduleSizes.AO !== this.currentConfig.aoModuleSize) return false;

    // CPU-only 盘柜不会写入旧 IO 表的 Config，等价判断时不应要求旧表包含它们。
    const currentCabinets = new Map(
      this.currentConfig.cabinets
        .filter((cabinet) => !cabinet.isCPUOnly)
        .map((cabinet) => [normalizeCabinetName(cabinet.name), cabinet]),
    );
    if (currentCabinets.size !== parsed.cabinets.length) return false;
    return parsed.cabinets.every((parsedCabinet) => {
      const currentCabinet = currentCabinets.get(normalizeCabinetName(parsedCabinet.name));
      if (!currentCabinet || currentCabinet.location !== parsedCabinet.location) return false;
      if (currentCabinet.stations.length !== parsedCabinet.stations.length) return false;
      return parsedCabinet.stations.every((parsedStation, stationIndex) => {
        const currentStation = currentCabinet.stations[stationIndex];
        if (!currentStation || currentStation.name !== parsedStation.name || currentStation.slots.length !== parsedStation.slots.length) return false;
        return parsedStation.slots.every((parsedSlot, slotIndex) => {
          const currentSlot = currentStation.slots[slotIndex];
          return !!currentSlot
            && currentSlot.slotNumber === parsedSlot.slotNumber
            && currentSlot.moduleType === parsedSlot.moduleType
            && currentSlot.startAddress === parsedSlot.startAddress
            && currentSlot.endAddress === parsedSlot.endAddress
            && currentSlot.iStartAddress === parsedSlot.iStartAddress
            && currentSlot.iEndAddress === parsedSlot.iEndAddress
            && (!parsedSlot.communicationRowPresent
              || (communication.addresses.get(currentSlot.id) ?? '') === String(parsedSlot.stationNumber ?? parsedSlot.imIpAddress ?? ''));
        });
      });
    });
  }

  isParsedConfigsEquivalentToCurrent(): boolean {
    const parsed = this.parsedConfig;
    if (!parsed || parsed.plcs.length !== this.currentConfigs.length) return false;
    return parsed.plcs.every((parsedPLC, index) => {
      const current = this.currentConfigs[index];
      if (!current) return false;
      const child = new ModuleConfigGenerator(current, this.deviceTypes, [current]);
      child.parsedConfig = {
        projectName: parsed.projectName,
        plcs: [parsedPLC],
        plcInfo: parsedPLC.plcInfo,
        cabinets: parsedPLC.cabinets,
        moduleSizes: parsedPLC.moduleSizes,
      };
      return child.isParsedConfigEquivalentToCurrent();
    });
  }

  buildPlansForAllPLCs(
    pointUsage: CabinetPointUsage,
    existingData: ExistingSheetData,
    devices: ImportedDevice[],
    oldSheetCabinets: string[],
  ): MultiPLCModuleGenerationPlan {
    const parsed = this.parsedConfig;
    if (!parsed || parsed.plcs.length === 0) {
      const plan = this.buildPlan(pointUsage, existingData, devices, oldSheetCabinets);
      return { configs: [plan.config], preview: plan.preview };
    }

    const configs: PLCConfig[] = [];
    const preview: CabinetModulePlan[] = [];
    const assignedCurrentIds = new Set<string>();

    parsed.plcs.forEach((parsedPLC, index) => {
      const cabinetKeys = new Set(parsedPLC.cabinets.map((cabinet) => normalizeCabinetName(cabinet.name)));
      const usageForPLC = Object.fromEntries(
        Object.entries(pointUsage).filter(([name]) => cabinetKeys.has(normalizeCabinetName(name)))
      ) as CabinetPointUsage;
      const existingForPLC = Object.fromEntries(
        Object.entries(existingData).filter(([name]) => cabinetKeys.has(normalizeCabinetName(name)))
      ) as ExistingSheetData;
      const devicesForPLC = devices.filter((device) => cabinetKeys.has(normalizeCabinetName(device.cabinetName)));
      const cabinetsForPLC = oldSheetCabinets.filter((name) => cabinetKeys.has(normalizeCabinetName(name)));

      const modelMatch = this.currentConfigs.find((config) =>
        !assignedCurrentIds.has(config.id)
        && config.plcModel.trim().toLowerCase() === parsedPLC.plcInfo.plcModel.trim().toLowerCase()
      );
      const indexedMatch = this.currentConfigs[index] && !assignedCurrentIds.has(this.currentConfigs[index].id)
        ? this.currentConfigs[index]
        : undefined;
      const unassignedMatch = this.currentConfigs.find((config) => !assignedCurrentIds.has(config.id));
      const existingBase = modelMatch || indexedMatch || unassignedMatch;
      const now = Date.now();
      const baseConfig = existingBase || {
        ...this.currentConfig,
        id: `config-ioadd-${now}-${index}`,
        plcModel: parsedPLC.plcInfo.plcModel || `PLC${index + 1}`,
        cabinets: [],
        createdAt: now,
        updatedAt: now,
      };
      assignedCurrentIds.add(baseConfig.id);

      const child = new ModuleConfigGenerator(baseConfig, this.deviceTypes, [baseConfig]);
      child.parsedConfig = {
        projectName: parsed.projectName,
        plcs: [parsedPLC],
        plcInfo: parsedPLC.plcInfo,
        cabinets: parsedPLC.cabinets,
        moduleSizes: parsedPLC.moduleSizes,
      };
      const plan = child.buildPlan(usageForPLC, existingForPLC, devicesForPLC, cabinetsForPLC);
      configs.push(plan.config);
      preview.push(...plan.preview);
    });

    return { configs, preview };
  }

  /**
   * 计算新增设备在每个盘柜的点位需求。
   */
  computeRequirements(devices: ImportedDevice[], oldSheetCabinets: string[]): Record<string, CabinetPointRequirement> {
    const importer = new DeviceInfoImporter(this.currentConfig, this.deviceTypes, oldSheetCabinets);
    const result = importer.checkOverflow(devices);
    return result.cabinetRequirements;
  }

  /**
   * 基于旧表统计和新设备需求，生成新的 PLC 模块配置（仅替换 cabinets）。
   */
  buildPlan(
    pointUsage: CabinetPointUsage,
    existingData: ExistingSheetData,
    devices: ImportedDevice[],
    oldSheetCabinets: string[]
  ): ModuleGenerationPlan {
    const requirements = this.computeRequirements(devices, oldSheetCabinets);

    // 标准化盘柜名 -> 原始盘柜名
    const normalizedToOriginal: Record<string, string> = {};
    Object.keys(pointUsage).forEach((name) => {
      normalizedToOriginal[normalizeCabinetName(name)] = name;
    });
    Object.keys(requirements).forEach((key) => {
      if (!normalizedToOriginal[key]) {
        const device = devices.find((d) => normalizeCabinetName(d.cabinetName) === key);
        normalizedToOriginal[key] = device?.cabinetName || key;
      }
    });

    const panelConfig = this.deviceTypes.find((dt) => dt.name === 'Panel');

    // 标记哪些盘柜在旧表中已包含 Panel 点位，避免重复计算
    const cabinetsWithExistingPanel = new Set<string>();
    if (existingData) {
      Object.entries(existingData).forEach(([cabinetName, rows]) => {
        const hasPanel = rows.some((row) =>
          row.colValues.some((cv) => cv.col === IO_DETAIL_COLUMNS.equipment.index && cv.value.toLowerCase() === 'panel')
        );
        if (hasPanel) {
          cabinetsWithExistingPanel.add(normalizeCabinetName(cabinetName));
        }
      });
    }

    // 计算每个盘柜 Panel 点位的类型分布
    const panelCountsPerCabinet: Record<string, CabinetPointRequirement> = {};
    Object.keys(requirements).forEach((key) => {
      const originalName = normalizedToOriginal[key] || key;
      const counts: CabinetPointRequirement = { DI: 0, DO: 0, AI: 0, AO: 0 };
      if (panelConfig) {
        generateDevicePoints(originalName, panelConfig).forEach((p) => {
          counts[p.ioType]++;
        });
      }
      panelCountsPerCabinet[key] = counts;
    });

    // 优先使用旧 IO 表 Config / IO点位统计 中的模块点数
    const moduleSizes: Record<'DI' | 'DO' | 'AI' | 'AO', number> = this.parsedConfig?.moduleSizes
      ? { ...this.parsedConfig.moduleSizes }
      : {
          DI: this.currentConfig.diModuleSize,
          DO: this.currentConfig.doModuleSize,
          AI: this.currentConfig.aiModuleSize,
          AO: this.currentConfig.aoModuleSize,
        };

    const parsedPLCInfo = this.parsedConfig?.plcInfo;
    const parsedSlaveType = parsedPLCInfo?.slaveType ?? this.currentConfig.slaveType;
    const plcType = parsedPLCInfo?.plcType ?? this.currentConfig.plcType;
    const stationProtocol = parsedPLCInfo?.stationProtocol ?? getStationProtocol({ ...this.currentConfig, plcType });
    const addressStrategy: 'standard' | 'et200sp-ha' = parsedSlaveType === 'ET200SP-HA' ? 'et200sp-ha' : 'standard';

    const commModuleType = getDefaultStationAdapter({ plcType, slaveType: parsedSlaveType }, stationProtocol);
    const generatedCabinets: CabinetConfig[] = [];
    const preview: CabinetModulePlan[] = [];
    const addressCalculator = getAddressCalculator(addressStrategy, this.currentConfig);

    const allCabinetKeys = new Set([
      ...Object.keys(pointUsage).map(normalizeCabinetName),
      ...Object.keys(requirements),
      ...this.parsedConfig?.cabinets.map((cabinet) => normalizeCabinetName(cabinet.name)) ?? [],
    ]);

    let cabinetIndex = 0;
    allCabinetKeys.forEach((key) => {
      const originalName = normalizedToOriginal[key] || this.parsedConfig?.cabinets.find((cabinet) => normalizeCabinetName(cabinet.name) === key)?.name || key;
      const existingCabinet = this.currentConfig.cabinets.find(
        (c) => normalizeCabinetName(c.name) === key
      );
      const parsedCabinet = this.parsedConfig?.cabinets.find(
        (c) => normalizeCabinetName(c.name) === key
      );
      const location = parsedCabinet?.location || existingCabinet?.location || '电气间';

      const reqBase = requirements[key] || { DI: 0, DO: 0, AI: 0, AO: 0 };
      const req: CabinetPointRequirement = { ...reqBase };

      // 旧表已包含 Panel 时，从新增需求中扣除 Panel 点位，避免重复占用模块
      if (panelConfig && cabinetsWithExistingPanel.has(key)) {
        const panelCounts = panelCountsPerCabinet[key] || { DI: 0, DO: 0, AI: 0, AO: 0 };
        IO_TYPES.forEach((type) => {
          req[type] = Math.max(0, req[type] - panelCounts[type]);
        });
      }

      // 优先从旧表 Config 中读取盘柜/站点/槽位结构，保证模块数量与地址正确
      let cabinet: CabinetConfig;
      let typePlans: Record<'DI' | 'DO' | 'AI' | 'AO', ModuleTypePlan>;

      if (parsedCabinet) {
        const rebuildResult = this.buildCabinetFromParsedConfig(
          parsedCabinet,
          originalName,
          location,
          existingCabinet?.id,
          req,
          pointUsage[originalName],
          moduleSizes,
          addressCalculator,
          cabinetIndex,
        );
        cabinet = rebuildResult.cabinet;
        typePlans = rebuildResult.typePlans;
      } else {
        const fallbackResult = this.buildCabinetFromScratch(
          originalName,
          location,
          existingCabinet?.id,
          req,
          pointUsage[originalName],
          moduleSizes,
          addressCalculator,
          commModuleType,
          parsedSlaveType === 'ET200SP-HA',
          cabinetIndex,
        );
        cabinet = fallbackResult.cabinet;
        typePlans = fallbackResult.typePlans;
      }

      // 没有任何槽位时不生成该盘柜
      if (cabinet.stations.length === 0 || cabinet.stations.every((s) => s.slots.length === 0)) {
        return;
      }

      // 如果只有通讯模块、没有 IO 模块，也不需要生成
      const allSlots = cabinet.stations.flatMap((s) => s.slots);
      if (!parsedCabinet && allSlots.length > 0 && allSlots.every((slot) => isCommunicationModule(slot.moduleType))) {
        return;
      }

      generatedCabinets.push(cabinet);
      preview.push({
        cabinetName: originalName,
        DI: typePlans.DI,
        DO: typePlans.DO,
        AI: typePlans.AI,
        AO: typePlans.AO,
      });

      cabinetIndex++;
    });

    const generatedConfig: PLCConfig = {
      ...this.currentConfig,
      projectName: this.parsedConfig?.projectName || this.currentConfig.projectName,
      plcType,
      plcModel: parsedPLCInfo?.plcModel ?? this.currentConfig.plcModel,
      slaveType: parsedSlaveType,
      stationProtocol,
      addressStrategy,
      diModuleSize: moduleSizes.DI,
      doModuleSize: moduleSizes.DO,
      aiModuleSize: moduleSizes.AI,
      aoModuleSize: moduleSizes.AO,
      cabinets: [
        ...this.currentConfig.cabinets.filter((cabinet) => cabinet.isCPUOnly),
        ...generatedCabinets,
      ],
      updatedAt: Date.now(),
    };

    if (this.parsedConfig) {
      generatedConfig.imIpStart = stationProtocol === 'profinet' ? getFirstImAddress(generatedConfig) : undefined;
    }

    return { config: migrateImSubnet(generatedConfig), preview };
  }

  /**
   * 从旧表 Config 解析出的盘柜结构重建 CabinetConfig，保持模块数量、地址与旧表一致。
   * 如果新增设备需求超出旧表容量，则在最后一个站点末尾追加模块并顺延地址。
   */
  private buildCabinetFromParsedConfig(
    parsedCabinet: ParsedCabinet,
    cabinetName: string,
    location: string,
    existingCabinetId: string | undefined,
    req: CabinetPointRequirement,
    usage: CabinetPointUsage[string] | undefined,
    moduleSizes: Record<'DI' | 'DO' | 'AI' | 'AO', number>,
    addressCalculator: AddressCalculator,
    cabinetIndex: number,
  ): { cabinet: CabinetConfig; typePlans: Record<'DI' | 'DO' | 'AI' | 'AO', ModuleTypePlan> } {
    const typePlans = {} as Record<'DI' | 'DO' | 'AI' | 'AO', ModuleTypePlan>;

    // 统计旧表中每种 IO 类型的模块数量
    const existingModuleCounts: Record<'DI' | 'DO' | 'AI' | 'AO', number> = {
      DI: 0,
      DO: 0,
      AI: 0,
      AO: 0,
    };

    // 重建站点/槽位，保留原始地址
    const stations: StationConfig[] = parsedCabinet.stations.map((parsedStation, stationIdx) => ({
      id: `station-${Date.now()}-${cabinetIndex}-${stationIdx}`,
      name: parsedStation.name || `Station#${stationIdx + 1}`,
      slots: parsedStation.slots.map((parsedSlot, slotIdx) => {
        if (IO_TYPES.includes(parsedSlot.moduleType as 'DI' | 'DO' | 'AI' | 'AO')) {
          existingModuleCounts[parsedSlot.moduleType as 'DI' | 'DO' | 'AI' | 'AO']++;
        }
        return this.parsedSlotToSlotConfig(parsedSlot, cabinetIndex, stationIdx, slotIdx);
      }),
    }));

    // 计算每种类型的占用/需求/总模块数
    IO_TYPES.forEach((type) => {
      const occupied = usage?.[type]?.occupied || 0;
      const required = req[type];
      const total = occupied + required;
      const moduleSize = moduleSizes[type];
      const neededModules = total > 0 ? Math.ceil(total / moduleSize) : existingModuleCounts[type];
      const finalModules = Math.max(existingModuleCounts[type], neededModules);
      typePlans[type] = { occupied, required, total, modules: finalModules };

      // 需要追加模块
      const extraModules = finalModules - existingModuleCounts[type];
      if (extraModules > 0 && moduleSize > 0) {
        this.appendExtraModules(stations, type, extraModules, moduleSize, addressCalculator, cabinetIndex);
      }
    });

    const cabinet: CabinetConfig = {
      id: existingCabinetId || `cabinet-${Date.now()}-${cabinetIndex}`,
      name: cabinetName,
      location,
      stations,
      isCPUOnly: false,
    };

    return { cabinet, typePlans };
  }

  /**
   * 将解析出的 ParsedSlot 转换为 SlotConfig，保留原始地址信息。
   */
  private parsedSlotToSlotConfig(
    parsedSlot: ParsedSlot,
    cabinetIndex: number,
    stationIndex: number,
    slotIndex: number,
  ): SlotConfig {
    return {
      id: `slot-${Date.now()}-${cabinetIndex}-${stationIndex}-${slotIndex}`,
      slotNumber: parsedSlot.slotNumber,
      moduleType: parsedSlot.moduleType,
      startAddress: parsedSlot.startAddress,
      endAddress: parsedSlot.endAddress,
      iStartAddress: parsedSlot.iStartAddress,
      iEndAddress: parsedSlot.iEndAddress,
      newPotentialGroup: parsedSlot.newPotentialGroup,
      stationNumber: parsedSlot.stationNumber,
      imIpAddress: parsedSlot.imIpAddress,
      imIpUnlocked: parsedSlot.imIpUnlocked,
    };
  }

  /**
   * 在最后一个站点末尾追加指定数量的 IO 模块，地址从该类型最后一个模块结束地址顺延。
   */
  private appendExtraModules(
    stations: StationConfig[],
    type: 'DI' | 'DO' | 'AI' | 'AO',
    count: number,
    moduleSize: number,
    addressCalculator: AddressCalculator,
    cabinetIndex: number,
  ): void {
    if (stations.length === 0) return;

    const lastStation = stations[stations.length - 1];
    let currentAddress = this.getNextAddressForType(stations, type, moduleSize, addressCalculator);
    const existingTypeSlots = stations.flatMap((station) => station.slots).filter((slot) => slot.moduleType === type);
    let currentIAddress = type === 'DO'
      ? this.currentConfig.et200spHaDoIStart
      : this.currentConfig.et200spHaAoIStart;
    if (existingTypeSlots.length > 0 && (type === 'DO' || type === 'AO')) {
      currentIAddress = Math.max(...existingTypeSlots.map(slot => slot.iEndAddress || 0)) + 1;
    }

    for (let i = 0; i < count; i++) {
      const nextSlotNumber = lastStation.slots.length > 0
        ? Math.max(...lastStation.slots.map((s) => s.slotNumber)) + 1
        : 1;

      let startAddr = currentAddress;
      let endAddr = currentAddress;
      let iStartAddr = 0;
      let iEndAddr = 0;

      if (addressCalculator.isET200SPHA) {
        const ranges = calculateHAModuleRanges(type, currentAddress, moduleSize, currentIAddress);
        startAddr = ranges.primary.start;
        endAddr = ranges.primary.end;
        currentAddress = ranges.primary.next;
        if (ranges.diagnosticInput) {
          iStartAddr = ranges.diagnosticInput.start;
          iEndAddr = ranges.diagnosticInput.end;
          currentIAddress = ranges.diagnosticInput.next;
        }
      } else {
        const ranges = calculateStandardModuleRanges(type, currentAddress, moduleSize);
        startAddr = ranges.primary.start;
        endAddr = ranges.primary.end;
        currentAddress = ranges.primary.next;
      }

      lastStation.slots.push({
        id: `slot-${Date.now()}-${cabinetIndex}-${stations.length - 1}-${lastStation.slots.length}`,
        slotNumber: nextSlotNumber,
        moduleType: type,
        startAddress: startAddr,
        endAddress: endAddr,
        iStartAddress: iStartAddr,
        iEndAddress: iEndAddr,
        newPotentialGroup: false,
      });
    }
  }

  /**
   * 获取某类型模块在现有站点中的下一个起始地址。
   * 如果没有该类型模块，则使用地址计算器的默认起始地址。
   */
  private getNextAddressForType(
    stations: StationConfig[],
    type: 'DI' | 'DO' | 'AI' | 'AO',
    moduleSize: number,
    addressCalculator: AddressCalculator,
  ): number {
    const typeSlots = stations.flatMap((s) => s.slots).filter((s) => s.moduleType === type);
    if (typeSlots.length > 0) {
      const lastSlot = typeSlots.sort((a, b) => a.startAddress - b.startAddress)[typeSlots.length - 1];
      return lastSlot.endAddress + 1;
    }

    switch (type) {
      case 'DI':
        return addressCalculator.getDiStart();
      case 'DO':
        return addressCalculator.isET200SPHA
          ? this.currentConfig.et200spHaDoQStart
          : addressCalculator.getDoStart();
      case 'AI':
        return addressCalculator.getAiStart();
      case 'AO':
        return addressCalculator.isET200SPHA
          ? this.currentConfig.et200spHaAoQStart
          : addressCalculator.getAoStart();
      default:
        return 0;
    }
  }

  /**
   * 没有旧表 Config 时的兜底逻辑：按占用+需求新建模块配置。
   */
  private buildCabinetFromScratch(
    cabinetName: string,
    location: string,
    existingCabinetId: string | undefined,
    req: CabinetPointRequirement,
    usage: CabinetPointUsage[string] | undefined,
    moduleSizes: Record<'DI' | 'DO' | 'AI' | 'AO', number>,
    addressCalculator: AddressCalculator,
    commModuleType: string | null,
    isET200SPHA: boolean,
    cabinetIndex: number,
  ): { cabinet: CabinetConfig; typePlans: Record<'DI' | 'DO' | 'AI' | 'AO', ModuleTypePlan> } {
    const slots: SlotConfig[] = [];
    if (commModuleType) {
      const interfaceCount = isET200SPHA ? 2 : 1;
      for (let slotNumber = 0; slotNumber < interfaceCount; slotNumber++) {
        slots.push(createDefaultSlot(slotNumber, commModuleType));
      }
    }

    const typePlans = {} as Record<'DI' | 'DO' | 'AI' | 'AO', ModuleTypePlan>;
    const nextPrimary = {
      DI: addressCalculator.isET200SPHA ? this.currentConfig.et200spHaDiStart : this.currentConfig.diStart,
      DO: addressCalculator.isET200SPHA ? this.currentConfig.et200spHaDoQStart : this.currentConfig.doStart,
      AI: addressCalculator.isET200SPHA ? this.currentConfig.et200spHaAiStart : this.currentConfig.aiStart,
      AO: addressCalculator.isET200SPHA ? this.currentConfig.et200spHaAoQStart : this.currentConfig.aoStart,
    };
    const nextDiagnosticI = {
      DO: this.currentConfig.et200spHaDoIStart,
      AO: this.currentConfig.et200spHaAoIStart,
    };

    IO_TYPES.forEach((type) => {
      const occupied = usage?.[type]?.occupied || 0;
      const required = req[type];
      const total = occupied + required;
      const moduleSize = moduleSizes[type];
      const moduleCount = total > 0 ? Math.ceil(total / moduleSize) : 0;

      typePlans[type] = { occupied, required, total, modules: moduleCount };

      for (let i = 0; i < moduleCount; i++) {
        const slot = createDefaultSlot(slots.length, type);
        const ranges = addressCalculator.isET200SPHA
          ? calculateHAModuleRanges(type, nextPrimary[type], moduleSize, type === 'DO' || type === 'AO' ? nextDiagnosticI[type] : undefined)
          : calculateStandardModuleRanges(type, nextPrimary[type], moduleSize);
        slot.startAddress = ranges.primary.start;
        slot.endAddress = ranges.primary.end;
        nextPrimary[type] = ranges.primary.next;
        if (ranges.diagnosticInput && (type === 'DO' || type === 'AO')) {
          slot.iStartAddress = ranges.diagnosticInput.start;
          slot.iEndAddress = ranges.diagnosticInput.end;
          nextDiagnosticI[type] = ranges.diagnosticInput.next;
        }
        slots.push(slot);
      }
    });

    const station: StationConfig = {
      id: `station-${Date.now()}-${cabinetIndex}`,
      name: 'Station#1',
      slots,
    };

    const cabinet: CabinetConfig = {
      id: existingCabinetId || `cabinet-${Date.now()}-${cabinetIndex}`,
      name: cabinetName,
      location,
      stations: [station],
      isCPUOnly: false,
    };

    return { cabinet, typePlans };
  }

  /**
   * 根据旧表占用情况构建 OccupiedRowMap，用于新增设备点位分配。
   * 对于已匹配的盘柜使用解析器返回的精确位图；对于未匹配的盘柜按已占用数量构造。
   */
  buildOccupiedMap(pointUsage: CabinetPointUsage, occupiedMap: OccupiedRowMap): OccupiedRowMap {
    const merged: OccupiedRowMap = {};
    Object.keys(pointUsage).forEach((cabinetName) => {
      merged[cabinetName] = { DI: new Set(), DO: new Set(), AI: new Set(), AO: new Set() };
      const existing = occupiedMap[cabinetName];
      if (existing) {
        merged[cabinetName] = existing;
      } else {
        IO_TYPES.forEach((type) => {
          const count = pointUsage[cabinetName][type].occupied;
          for (let i = 0; i < count; i++) {
            merged[cabinetName][type].add(i);
          }
        });
      }
    });
    return merged;
  }

  /**
   * 基于生成好的模块配置，为新增设备分配点位并生成完整 IO 表 Workbook。
   */
  generateWorkbook(
    config: PLCConfig | PLCConfig[],
    devices: ImportedDevice[],
    pointUsage: CabinetPointUsage,
    occupiedMap: OccupiedRowMap,
    existingData: ExistingSheetData
  ): XLSX.WorkBook {
    const configs = Array.isArray(config) ? config : [config];
    const importer = new DeviceInfoImporter(configs, this.deviceTypes, Object.keys(pointUsage));
    const mergedOccupiedMap = this.buildOccupiedMap(pointUsage, occupiedMap);
    const overflow = importer.checkOverflow(devices, mergedOccupiedMap);
    if (!overflow.success) {
      const details = overflow.overflowErrors.map((cabinet) =>
        `${cabinet.cabinetName}: ${cabinet.errors.map((error) => `${error.type} 缺少 ${error.exceeded} 点`).join('，')}`,
      );
      throw new Error(`空余点位不足，请先配置模块：\n${details.join('\n')}`);
    }
    const allocations = importer.allocatePoints(devices, mergedOccupiedMap);

    const workbook = generateWorkbooksWithDeviceData(
      configs,
      allocations,
      this.deviceTypes,
      Object.keys(existingData).length > 0 ? existingData : undefined
    );

    return workbook;
  }

  /**
   * 导出 IO 表到本地。
   */
  exportWorkbook(workbook: XLSX.WorkBook, projectName: string): void {
    const now = new Date();
    const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const filename = `${projectName || 'PLC'}-IO_List_FromIO_${dateStr}.xlsx`;
    exportWorkbook(workbook, filename);
  }
}
