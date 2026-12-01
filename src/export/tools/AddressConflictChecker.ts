/**
 * IO地址冲突检测工具
 * 
 * ===== 功能说明 =====
 * 用于检测PLC IO模块地址分配是否存在冲突，支持标准地址策略和ET200SP HA地址策略
 * 
 * ===== 地址分类 =====
 * - I区：DI（数字输入）、AI（模拟输入）
 * - Q区：DO（数字输出）、AO（模拟输出）
 * 
 * ===== 策略说明 =====
 * 标准策略：
 *   - DI：使用I区地址，起始地址 + 点数/8 - 1
 *   - AI：使用I区地址，起始地址 + 点数*2 - 1
 *   - DO：使用Q区地址，起始地址 + 点数/8 - 1
 *   - AO：使用Q区地址，起始地址 + 点数*2 - 1
 * 
 * ET200SP HA策略：
 *   - DI：使用I区地址，起始地址 ~ 起始地址 + 点数/8*2 - 1
 *   - AI：使用I区地址，起始地址 ~ 起始地址 + 点数*2 + 点数/8 - 1
 *   - DO：同时使用Q区地址和I区地址
 *     - Q区：startAddress ~ startAddress + 点数/8 - 1
 *     - I区：iStartAddress ~ iEndAddress
 *   - AO：同时使用Q区地址和I区地址
 *     - Q区：startAddress ~ startAddress + 点数*2 - 1
 *     - I区：iStartAddress ~ iEndAddress（每8点占用1个地址，不满8点按1个地址计算）
 * 
 * ===== 冲突检测规则 =====
 * 1. I区和Q区独立判断，互不干扰
 * 2. 同区地址段不能重叠
 * 3. 地址段冲突定义：新地址段的起始地址 <= 已有地址段的结束地址 
 *    且 新地址段的结束地址 >= 已有地址段的起始地址
 * 
 * ===== 使用示例 =====
 * import { checkAddressConflict, findAllConflicts } from './AddressConflictChecker';
 * 
 * // 检测特定地址是否冲突
 * const hasConflict = checkAddressConflict({
 *   cabinets: config.cabinets,
 *   diModuleSize: 32,
 *   doModuleSize: 32,
 *   aiModuleSize: 16,
 *   aoModuleSize: 8,
 *   addressStrategy: 'et200sp-ha',
 *   currentSlotId: 'slot-1',
 *   targetAddressType: 'DI',
 *   targetStartAddress: 100,
 * });
 * 
 * // 查找所有冲突
 * const conflicts = findAllConflicts({
 *   cabinets: config.cabinets,
 *   diModuleSize: 32,
 *   doModuleSize: 32,
 *   aiModuleSize: 16,
 *   aoModuleSize: 8,
 *   addressStrategy: 'et200sp-ha',
 * });
 */

import { CabinetConfig, SlotConfig, isCommunicationModule } from '../../types';
export { isCommunicationModule };

export type AddressStrategy = 'standard' | 'et200sp-ha';
export type AddressType = 'DI' | 'DO' | 'AI' | 'AO';
export type ZoneType = 'I' | 'Q';
export const MAX_ADDRESS = 8192;

export interface AddressRange {
  start: number;
  end: number;
  type: ZoneType;
}

export interface SlotAddressInfo {
  slotId: string;
  moduleType: string;
  startAddress: number;
  endAddress: number;
  iStartAddress: number;
  iEndAddress: number;
  ranges: AddressRange[];
}

export interface ConflictInfo {
  slotA: SlotAddressInfo;
  slotB: SlotAddressInfo;
  rangeA: AddressRange;
  rangeB: AddressRange;
}

export interface InvalidAddressInfo {
  cabinetName: string;
  stationName: string;
  slotName: string;
  zone: ZoneType;
  start: number;
  end: number;
  reason: string;
}

export interface AddressConflictParams {
  cabinets: CabinetConfig[];
  diModuleSize: number;
  doModuleSize: number;
  aiModuleSize: number;
  aoModuleSize: number;
  addressStrategy: AddressStrategy;
}

export interface CheckSingleAddressParams extends AddressConflictParams {
  currentSlotId: string;
  targetAddressType: AddressType;
  targetStartAddress: number;
  targetIStartAddress?: number;
}

export interface CalculatedAddressRange {
  start: number;
  end: number;
  next: number;
  zone: ZoneType;
}

export interface CalculatedModuleRanges {
  primary: CalculatedAddressRange;
  diagnosticInput?: CalculatedAddressRange;
}

/**
 * 获取模块的模块大小
 */
export const getModuleSize = (
  moduleType: AddressType,
  params: AddressConflictParams
): number => {
  switch (moduleType) {
    case 'DI': return params.diModuleSize;
    case 'DO': return params.doModuleSize;
    case 'AI': return params.aiModuleSize;
    case 'AO': return params.aoModuleSize;
    default: return 32;
  }
};

/**
 * 获取通信模块（IM、1794-AENTR等）的模块大小
 */
export const getCommunicationModuleSize = (_moduleType: string): number => 0;

export const calculateStandardModuleRanges = (
  moduleType: AddressType,
  startAddress: number,
  moduleSize: number,
): CalculatedModuleRanges => {
  const length = moduleType === 'DI' || moduleType === 'DO'
    ? moduleSize / 8
    : moduleSize * 2;
  const zone: ZoneType = moduleType === 'DI' || moduleType === 'AI' ? 'I' : 'Q';
  const end = startAddress + length - 1;
  return { primary: { start: startAddress, end, next: end + 1, zone } };
};

export const calculateHAModuleRanges = (
  moduleType: AddressType,
  primaryStart: number,
  moduleSize: number,
  diagnosticIStart?: number,
): CalculatedModuleRanges => {
  if (moduleType === 'DI') {
    const length = moduleSize / 8 * 2;
    const end = primaryStart + length - 1;
    return { primary: { start: primaryStart, end, next: end + 1, zone: 'I' } };
  }
  if (moduleType === 'AI') {
    const length = moduleSize * 2 + moduleSize / 8;
    const end = primaryStart + length - 1;
    return { primary: { start: primaryStart, end, next: end + 1, zone: 'I' } };
  }

  const qLength = moduleType === 'DO' ? moduleSize / 8 : moduleSize * 2;
  const iLength = moduleType === 'DO' ? moduleSize / 8 : Math.ceil(moduleSize / 8);
  const qEnd = primaryStart + qLength - 1;
  const iStart = diagnosticIStart ?? 0;
  const iEnd = iStart + iLength - 1;
  return {
    primary: { start: primaryStart, end: qEnd, next: qEnd + 1, zone: 'Q' },
    diagnosticInput: { start: iStart, end: iEnd, next: iEnd + 1, zone: 'I' },
  };
};

export const isAddressRangeValid = (range: Pick<AddressRange, 'start' | 'end'>): boolean => (
  Number.isInteger(range.start)
  && Number.isInteger(range.end)
  && range.start >= 0
  && range.end >= range.start
  && range.end <= MAX_ADDRESS
);

/**
 * 根据地址策略获取模块的地址段
 */
export const getAddressRanges = (
  moduleType: string,
  startAddress: number,
  endAddress: number,
  params: AddressConflictParams,
  iStartAddress = 0,
  iEndAddress = 0,
): AddressRange[] => {
  const ranges: AddressRange[] = [];
  
  if (isCommunicationModule(moduleType)) return ranges;
  
  const primaryType = moduleType as AddressType;
  ranges.push({
    start: startAddress,
    end: endAddress,
    type: primaryType === 'DI' || primaryType === 'AI' ? 'I' : 'Q',
  });
  if (params.addressStrategy === 'et200sp-ha' && (moduleType === 'DO' || moduleType === 'AO')) {
    ranges.push({ start: iStartAddress, end: iEndAddress, type: 'I' });
  }
  
  return ranges;
};

/**
 * 获取槽位的地址信息
 */
export const getSlotAddressInfo = (
  slot: SlotConfig,
  params: AddressConflictParams
): SlotAddressInfo | null => {
  if (isCommunicationModule(slot.moduleType)) return null;
  
  const ranges = getAddressRanges(
    slot.moduleType,
    slot.startAddress,
    slot.endAddress,
    params,
    slot.iStartAddress,
    slot.iEndAddress,
  );
  
  return {
    slotId: slot.id,
    moduleType: slot.moduleType,
    startAddress: slot.startAddress,
    endAddress: slot.endAddress,
    iStartAddress: slot.iStartAddress,
    iEndAddress: slot.iEndAddress,
    ranges,
  };
};

/**
 * 获取目标地址类型的区类型
 */
export const getZoneType = (
  addressType: AddressType,
  params: AddressConflictParams
): ZoneType[] => {
  if (params.addressStrategy === 'et200sp-ha') {
    if (addressType === 'DI' || addressType === 'AI') {
      return ['I'];
    } else {
      return ['I', 'Q'];
    }
  } else {
    return addressType === 'DI' || addressType === 'AI' ? ['I'] : ['Q'];
  }
};

/**
 * 计算地址段的结束地址（用于冲突检测）
 */
export const calculateEndAddress = (
  addressType: AddressType,
  startAddress: number,
  params: AddressConflictParams
): number => {
  const moduleSize = getModuleSize(addressType, params);
  
  if (addressType === 'DI' || addressType === 'DO') {
    const increment = moduleSize / 8;
    return startAddress + increment - 1;
  } else {
    const increment = moduleSize * 2;
    return startAddress + increment - 1;
  }
};

/**
 * 计算模块地址段的结束地址（简单版本，用于更新槽位地址）
 */
export const calculateModuleEndAddress = (
  startAddress: number,
  moduleType: string,
  moduleSize: number,
  addressStrategy: AddressStrategy = 'standard',
): number => {
  if (isCommunicationModule(moduleType)) {
    return startAddress;
  }
  const ranges = addressStrategy === 'et200sp-ha'
    ? calculateHAModuleRanges(moduleType as AddressType, startAddress, moduleSize)
    : calculateStandardModuleRanges(moduleType as AddressType, startAddress, moduleSize);
  return ranges.primary.end;
};

/**
 * 检查两个地址段是否重叠
 */
export const isRangeOverlap = (rangeA: AddressRange, rangeB: AddressRange): boolean => {
  if (rangeA.type !== rangeB.type) return false;
  return !(rangeA.end < rangeB.start || rangeA.start > rangeB.end);
};

/**
 * 检查特定地址是否与现有地址冲突
 */
export const checkAddressConflict = (params: CheckSingleAddressParams): boolean => {
  const {
    cabinets,
    diModuleSize,
    doModuleSize,
    aiModuleSize,
    aoModuleSize,
    addressStrategy,
    currentSlotId,
    targetAddressType,
    targetStartAddress,
    targetIStartAddress,
  } = params;

  const conflictParams: AddressConflictParams = {
    cabinets,
    diModuleSize,
    doModuleSize,
    aiModuleSize,
    aoModuleSize,
    addressStrategy,
  };

  const moduleSize = getModuleSize(targetAddressType, conflictParams);
  const calculated = addressStrategy === 'et200sp-ha'
    ? calculateHAModuleRanges(targetAddressType, targetStartAddress, moduleSize, targetIStartAddress)
    : calculateStandardModuleRanges(targetAddressType, targetStartAddress, moduleSize);
  const targetRanges: AddressRange[] = [
    { start: calculated.primary.start, end: calculated.primary.end, type: calculated.primary.zone },
  ];
  if (calculated.diagnosticInput) {
    targetRanges.push({
      start: calculated.diagnosticInput.start,
      end: calculated.diagnosticInput.end,
      type: calculated.diagnosticInput.zone,
    });
  }

  // 遍历所有槽位检查冲突
  for (const cabinet of cabinets) {
    for (const station of cabinet.stations) {
      for (const slot of station.slots) {
        if (slot.id === currentSlotId) continue;
        if (isCommunicationModule(slot.moduleType)) continue;

        const slotInfo = getSlotAddressInfo(slot, conflictParams);
        if (!slotInfo) continue;

        for (const targetRange of targetRanges) {
          for (const slotRange of slotInfo.ranges) {
            if (isRangeOverlap(targetRange, slotRange)) {
              return true;
            }
          }
        }
      }
    }
  }

  return false;
};

/**
 * 查找所有地址冲突
 */
export const findAllConflicts = (params: AddressConflictParams): ConflictInfo[] => {
  const conflicts: ConflictInfo[] = [];
  
  // 收集所有槽位的地址信息
  const allSlots: { slotInfo: SlotAddressInfo; cabinetId: string; stationId: string }[] = [];
  
  for (const cabinet of params.cabinets) {
    for (const station of cabinet.stations) {
      for (const slot of station.slots) {
        if (isCommunicationModule(slot.moduleType)) continue;
        
        const slotInfo = getSlotAddressInfo(slot, params);
        if (slotInfo) {
          allSlots.push({ slotInfo, cabinetId: cabinet.id, stationId: station.id });
        }
      }
    }
  }

  // 检查所有槽位组合
  for (let i = 0; i < allSlots.length; i++) {
    for (let j = i + 1; j < allSlots.length; j++) {
      const slotA = allSlots[i];
      const slotB = allSlots[j];

      for (const rangeA of slotA.slotInfo.ranges) {
        for (const rangeB of slotB.slotInfo.ranges) {
          if (isRangeOverlap(rangeA, rangeB)) {
            conflicts.push({
              slotA: slotA.slotInfo,
              slotB: slotB.slotInfo,
              rangeA,
              rangeB,
            });
          }
        }
      }
    }
  }

  return conflicts;
};

export const findInvalidAddressRanges = (params: AddressConflictParams): InvalidAddressInfo[] => {
  const invalid: InvalidAddressInfo[] = [];
  for (const cabinet of params.cabinets) {
    for (const station of cabinet.stations) {
      for (const slot of station.slots) {
        const slotInfo = getSlotAddressInfo(slot, params);
        if (!slotInfo) continue;
        for (const range of slotInfo.ranges) {
          if (!isAddressRangeValid(range)) {
            invalid.push({
              cabinetName: cabinet.name,
              stationName: station.name,
              slotName: `${slot.moduleType}(${slot.slotNumber})`,
              zone: range.type,
              start: range.start,
              end: range.end,
              reason: `地址必须为非负整数，且结束地址不能超过 ${MAX_ADDRESS}`,
            });
          }
        }
      }
    }
  }
  return invalid;
};

/**
 * 生成冲突报告文本
 */
export const generateConflictReport = (conflicts: ConflictInfo[]): string => {
  if (conflicts.length === 0) {
    return '未发现地址冲突';
  }

  const lines: string[] = [`发现 ${conflicts.length} 处地址冲突：\n`];

  conflicts.forEach((conflict, index) => {
    lines.push(
      `${index + 1}. ${conflict.slotA.moduleType}(区:${conflict.rangeA.type} ${conflict.rangeA.start}-${conflict.rangeA.end}) `
      + `与 ${conflict.slotB.moduleType}(区:${conflict.rangeB.type} ${conflict.rangeB.start}-${conflict.rangeB.end}) 重叠`
    );
  });

  return lines.join('\n');
};

export interface DetailedConflictInfo {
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
}

/**
 * 查找所有地址冲突并返回详细信息（包含盘柜名、站点名、模块名）
 */
export const findAllConflictsWithDetails = (params: AddressConflictParams): DetailedConflictInfo[] => {
  const conflicts = findAllConflicts(params);
  const detailedConflicts: DetailedConflictInfo[] = [];

  for (const conflict of conflicts) {
    let cabinetName = '';
    let stationName = '';
    let slotAName = '';
    let slotBName = '';

    for (const cabinet of params.cabinets) {
      for (const station of cabinet.stations) {
        const slotA = station.slots.find(s => s.id === conflict.slotA.slotId);
        const slotB = station.slots.find(s => s.id === conflict.slotB.slotId);
        
        if (slotA) {
          cabinetName = cabinet.name;
          stationName = station.name;
          slotAName = `${slotA.moduleType}(${slotA.slotNumber})`;
        }
        if (slotB) {
          slotBName = `${slotB.moduleType}(${slotB.slotNumber})`;
        }
      }
    }

    detailedConflicts.push({
      cabinetName,
      stationName,
      slotAName,
      slotBName,
      rangeAType: conflict.rangeA.type,
      rangeAStart: conflict.rangeA.start,
      rangeAEnd: conflict.rangeA.end,
      rangeBType: conflict.rangeB.type,
      rangeBStart: conflict.rangeB.start,
      rangeBEnd: conflict.rangeB.end,
    });
  }

  return detailedConflicts;
};

/**
 * 获取指定槽位的地址段描述
 */
export const getSlotAddressDescription = (
  slot: SlotConfig,
  params: AddressConflictParams
): string => {
  const slotInfo = getSlotAddressInfo(slot, params);
  if (!slotInfo) return '';

  const rangeDescs = slotInfo.ranges.map(
    r => `${r.type}区: ${r.start}-${r.end}`
  );

  return `${slotInfo.moduleType}(${rangeDescs.join(', ')})`;
};
