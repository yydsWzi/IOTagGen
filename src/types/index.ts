/**
 * PLC IO表生成系统 - 类型定义
 * 
 * ===== 功能说明 =====
 * 定义系统中所有核心数据类型和接口，包括：
 * - PLC配置结构（SlotConfig、StationConfig、CabinetConfig）
 * - 从站类型（SlaveType）
 * - 地址计算器接口（AddressCalculator）
 * - 项目信息（ProjectInfo）
 * - 模块类型常量（SIEMENS_MODULE_TYPES、AB_MODULE_TYPES）
 * - 设备类型配置（DeviceTypeConfig）
 * 
 * ===== 数据结构 =====
 * SlotConfig: 槽位配置（模块类型、起始地址、结束地址、新电位组）
 * StationConfig: 站点配置（站点名称、槽位列表）
 * CabinetConfig: 盘柜配置（盘柜名称、位置、站点列表、CPU标记）
 * PLCConfig: PLC配置（PLC类型、从站类型、模块容量、地址策略、盘柜列表）
 * DeviceTypeConfig: 设备类型配置（设备类型名称、DI/DO/AI/AO点数）
 * 
 * ===== 地址策略 =====
 * - standard: 标准地址策略（DI/DO使用Q区，AI/AO使用I区）
 * - et200sp-ha: ET200SP HA高可用策略（DI/AI仅I区，DO/AO有I区和Q区）
 */

export interface SlotConfig {
  id: string;
  /** Manual IPv4 for an unlocked Siemens IM. */
  imIpAddress?: string;
  imIpUnlocked?: boolean;
  imIpReserved?: string;
  stationNumber?: number;
  slotNumber: number;
  startAddress: number;
  moduleType: string;
  endAddress: number;
  /** ET200SP HA DO/AO diagnostic input range. */
  iStartAddress: number;
  iEndAddress: number;
  newPotentialGroup: boolean;
}

export interface StationConfig {
  id: string;
  name: string;
  slots: SlotConfig[];
}

export type SlaveType = '1756' | '1794' | 'ET200SP' | 'ET200SP-HA' | 'ET200M';
export type StationProtocol = 'profinet' | 'profibus' | 'ethernet-ip' | 'controlnet';

export interface CabinetConfig {
  id: string;
  name: string;
  location: string;
  stations: StationConfig[];
  isCPUOnly: boolean;
}

export interface AddressCalculator {
  calculateDIAddress: (currentAddress: number, moduleSize: number) => { start: number; end: number; next: number };
  calculateDOAddress: (currentAddress: number, moduleSize: number) => { start: number; end: number; next: number };
  calculateAIAddress: (currentAddress: number, moduleSize: number) => { start: number; end: number; next: number };
  calculateAOAddress: (currentAddress: number, moduleSize: number) => { start: number; end: number; next: number };
  getDiStart: () => number;
  getDoStart: () => number;
  getAiStart: () => number;
  getAoStart: () => number;
  isET200SPHA: boolean;
}

export interface PLCConfig {
  id: string;
  imIpStart?: string;
  plcType: 'siemens' | 'ab';
  plcModel: string;
  slaveType: SlaveType;
  stationProtocol?: StationProtocol;
  projectName: string;
  diModuleSize: number;
  doModuleSize: number;
  aiModuleSize: number;
  aoModuleSize: number;
  addressStrategy: 'standard' | 'et200sp-ha';
  diStart: number;
  doStart: number;
  aiStart: number;
  aoStart: number;
  et200spHaDiStart: number;
  et200spHaDoIStart: number;
  et200spHaDoQStart: number;
  et200spHaAiStart: number;
  et200spHaAoIStart: number;
  et200spHaAoQStart: number;
  defaultFeature: string;
  defaultDevice: string;
  defaultEquipment: string;
  defaultLocation: string;
  cabinets: CabinetConfig[];
  createdAt: number;
  updatedAt: number;
}

export const SIEMENS_MODULE_TYPES = ['IM', 'DI', 'DO', 'AI', 'AO'] as const;
export const AB_CONTROLNET_MODULES = ['1756-CN2R', '1756-CNB', '1756-CNBR', '1794-ACN15', '1794-ACNR15'] as const;
export const AB_ETHERNET_MODULES = ['1794-AENTR', '1756-EN2TR'] as const;
export const AB_MODULE_TYPES = [...AB_ETHERNET_MODULES, ...AB_CONTROLNET_MODULES, 'DI', 'DO', 'AI', 'AO'] as const;
export const MODULE_TYPES = ['IM', ...AB_MODULE_TYPES] as const;

export const MODULE_ADDRESS_INCREMENT: Record<string, number> = {
  'IM': 0,
  'DI': 4,
  'DO': 4,
  'AI': 32,
  'AO': 32,
  '1794-AENTR': 0,
  '1756-CN2R': 0,
  '1756-EN2TR': 0,
};

export const isCommunicationModule = (moduleType: string): boolean => {
  return ['IM', ...AB_ETHERNET_MODULES, ...AB_CONTROLNET_MODULES].includes(moduleType);
};

/** Assign physical ET200SP slots, reserving slots 0 and 1 for redundant HA interfaces. */
export const getStationSlotNumbers = (moduleTypes: string[], isET200SPHA: boolean): number[] => {
  const communicationCount = moduleTypes.filter(isCommunicationModule).length;
  const firstIOModuleSlot = isET200SPHA ? Math.max(2, communicationCount) : 1;
  let communicationIndex = 0;
  let ioModuleIndex = 0;

  return moduleTypes.map((moduleType) => {
    if (!isCommunicationModule(moduleType)) return firstIOModuleSlot + ioModuleIndex++;
    return isET200SPHA ? communicationIndex++ : 0;
  });
};

export const STANDARD_ADDRESS_STRATEGY: AddressCalculator = {
  calculateDIAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize / 8;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  calculateDOAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize / 8;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  calculateAIAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize * 2;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  calculateAOAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize * 2;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  getDiStart: () => 0,
  getDoStart: () => 0,
  getAiStart: () => 512,
  getAoStart: () => 512,
  isET200SPHA: false,
};

export const ET200SP_HA_ADDRESS_STRATEGY: AddressCalculator = {
  calculateDIAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize / 8;
    const end = start + increment * 2 - 1;
    return { start, end, next: end + 1 };
  },
  calculateDOAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize / 8;
    const end = start + increment * 2 - 1;
    return { start, end, next: end + 1 };
  },
  calculateAIAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize * 2;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  calculateAOAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize * 2;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  getDiStart: () => 0,
  getDoStart: () => 4000,
  getAiStart: () => 512,
  getAoStart: () => 4500,
  isET200SPHA: true,
};

export const createET200SPHACalculator = (config: PLCConfig): AddressCalculator & {
  getDoQStart: () => number;
  getAoQStart: () => number;
  calculateDOQAddress: (currentAddress: number, moduleSize: number) => { start: number; end: number; next: number };
  calculateAOQAddress: (currentAddress: number, moduleSize: number) => { start: number; end: number; next: number };
} => ({
  // DI结束地址 = 起始地址 + (点数 / 8 * 2) - 1
  calculateDIAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const end = start + (moduleSize / 8 * 2) - 1;
    return { start, end, next: end + 1 };
  },
  // DO地址I区结束 = 起始地址 + 点数 / 8 - 1
  calculateDOAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const end = start + moduleSize / 8 - 1;
    return { start, end, next: end + 1 };
  },
  // AI地址结束 = 起始地址 + 点数 * 2 + 点数 / 8 - 1
  calculateAIAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const end = start + moduleSize * 2 + moduleSize / 8 - 1;
    return { start, end, next: end + 1 };
  },
  // AO地址I区结束 = 起始地址 + ceil(点数/8) - 1（每8点占用1个地址，不满8点按1个地址计算）
  calculateAOAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = Math.ceil(moduleSize / 8);
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  // DO地址Q区结束 = 起始地址 + 点数 / 8 - 1
  calculateDOQAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const end = start + moduleSize / 8 - 1;
    return { start, end, next: end + 1 };
  },
  // AO地址Q区结束 = 起始地址 + 点数 * 2 - 1
  calculateAOQAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const end = start + moduleSize * 2 - 1;
    return { start, end, next: end + 1 };
  },
  getDiStart: () => config.et200spHaDiStart,
  getDoStart: () => config.et200spHaDoIStart,
  getAiStart: () => config.et200spHaAiStart,
  getAoStart: () => config.et200spHaAoIStart,
  getDoQStart: () => config.et200spHaDoQStart,
  getAoQStart: () => config.et200spHaAoQStart,
  isET200SPHA: true,
});

export const createStandardCalculator = (config: PLCConfig): AddressCalculator => ({
  calculateDIAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize / 8;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  calculateDOAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize / 8;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  calculateAIAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize * 2;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  calculateAOAddress: (currentAddress, moduleSize) => {
    const start = currentAddress;
    const increment = moduleSize * 2;
    const end = start + increment - 1;
    return { start, end, next: end + 1 };
  },
  getDiStart: () => config.diStart,
  getDoStart: () => config.doStart,
  getAiStart: () => config.aiStart,
  getAoStart: () => config.aoStart,
  isET200SPHA: false,
});

export const getAddressCalculator = (strategy: 'standard' | 'et200sp-ha', config?: PLCConfig): AddressCalculator => {
  if (config) {
    if (strategy === 'et200sp-ha') {
      return createET200SPHACalculator(config);
    }
    return createStandardCalculator(config);
  }
  return strategy === 'et200sp-ha' ? ET200SP_HA_ADDRESS_STRATEGY : STANDARD_ADDRESS_STRATEGY;
};

export const createDefaultConfig = (projectName?: string): PLCConfig => ({
  id: `config-${Date.now()}`,
  plcType: 'siemens',
  plcModel: '',
  slaveType: 'ET200SP',
  projectName: projectName || 'CS-GMS-TEST',
  diModuleSize: 32,
  doModuleSize: 32,
  aiModuleSize: 16,
  aoModuleSize: 8,
  addressStrategy: 'standard',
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
  defaultFeature: 'NO',
  defaultDevice: 'DRY',
  defaultEquipment: 'Alarm',
  defaultLocation: '电气间',
  cabinets: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

export const DEFAULT_CONFIG: PLCConfig = createDefaultConfig();

export const createDefaultCabinet = (index: number, projectName?: string): CabinetConfig => ({
  id: `cabinet-${Date.now()}-${index}`,
  name: index === 0 
    ? `${projectName || 'CS-GMS-TEST'}-PLC-PANEL-01`
    : `${projectName || 'CS-GMS-TEST'}-RIO-PANEL-${String(index).padStart(2, '0')}`,
  location: '电气间',
  stations: [],
  isCPUOnly: false,
});

export const createDefaultSlot = (slotNumber: number, moduleType: string = 'DI'): SlotConfig => ({
  id: `slot-${Date.now()}-${slotNumber}`,
  slotNumber,
  startAddress: 0,
  moduleType,
  endAddress: 3,
  iStartAddress: 0,
  iEndAddress: 0,
  newPotentialGroup: false,
});

export const createDefaultStation = (index: number): StationConfig => ({
  id: `station-${Date.now()}-${index}`,
  name: `Station#${index + 1}`,
  slots: [
    createDefaultSlot(0),
    createDefaultSlot(1),
    createDefaultSlot(2),
    createDefaultSlot(3),
  ],
});

/**
 * 设备类型配置接口
 * 用于IO表生成功能，配置每种设备类型的DI、DO、AI、AO点数
 */
export interface DeviceTypeConfig {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  diPoints: number;
  doPoints: number;
  aiPoints: number;
  aoPoints: number;
  isCustom: boolean;
  presetConfigs: PresetPointConfig[];
  /** 当前选中的预设名称，用于区分点数相同但点位语义不同的方案 */
  selectedPresetName?: string;
  inputValves?: number;
  outputValves?: number;
  secondPower?: 'E' | 'N' | null;
  doorAlarm?: boolean;  // 开门报警（Panel设备）
  tempAlarm?: boolean;  // 温度报警（Panel设备）
  statusFeedback?: boolean;  // 状态反馈（EEF设备）
  currentConfigType?: 'static' | 'dry-contact' | 'ethernet';
  ptMode?: 'single' | 'mainOnly' | 'allValves';
  onlyPT?: boolean;  // 仅PT模式（仅VDP/VMP）
  // 基础DI勾选项（仅干接点）
  drivePressureLow?: boolean;  // 驱动压力低
  exhaustInsufficient?: boolean;  // 排风不足
  emo?: boolean;  // EMO
  powerFault?: boolean;  // 电源故障
  extraDi?: ExtraPoint[];  // 额外DI点列表
  extraDo?: ExtraPoint[];  // 额外DO点列表
  extraAi?: ExtraPoint[];  // 额外AI点列表
  extraAo?: ExtraPoint[];  // 额外AO点列表
  customPoints?: CustomDevicePoint[];  // 自定义设备的点位配置
  pointOrder?: Pick<CustomDevicePoint, 'ioType' | 'tagName'>[]; // 预设点位按类型和后缀排序
}

/**
 * 额外点位配置（带名称和注释）
 */
export interface ExtraPoint {
  name: string;
  comment: string;
}

/**
 * 自定义设备点位配置
 */
export interface CustomDevicePoint {
  tagName: string;   // 点位名称（不含设备名前缀，导出时自动加 deviceName_）
  comment: string;   // 点位注释（不含设备名前缀，导出时自动加 deviceName_）
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  isNC?: boolean;    // DO点位是否使用NC触点（默认false=NO），影响Excel M列Feature
}

/**
 * 预设点位配置
 * 用于快速切换常用点位配置方案
 */
export interface PresetPointConfig {
  name: string;
  diPoints: number;
  doPoints: number;
  aiPoints: number;
  aoPoints: number;
  configType?: 'static' | 'dry-contact' | 'ethernet';
}

/**
 * 预设设备类型列表
 */
export const SIGNAL_DEVICE_ALIASES = {
  FAN: 'EEF',
  EQ: 'SEI',
  PAS: 'PA',
  GC: 'Gas Cabinet',
  MIXER: 'Gas Cabinet',
} as const;

export function resolveSignalDeviceAlias(name: string): string {
  const key = name.trim().toUpperCase().replace(/\s+/g, '');
  return Object.prototype.hasOwnProperty.call(SIGNAL_DEVICE_ALIASES, key)
    ? SIGNAL_DEVICE_ALIASES[key as keyof typeof SIGNAL_DEVICE_ALIASES] : name;
}

export const PRESET_DEVICE_TYPES: DeviceTypeConfig[] = [
  { id: 'panel', name: 'Panel', description: '控制盘柜报警', aliases: [], diPoints: 3, doPoints: 0, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [], secondPower: null, doorAlarm: false, tempAlarm: false },
  { id: 'power', name: 'Power', description: '电源故障', aliases: [], diPoints: 1, doPoints: 0, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'alarm', name: 'Alarm', description: '报警点位', aliases: [], diPoints: 1, doPoints: 0, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'emo', name: 'EMO', description: '紧急停机按钮', aliases: [], diPoints: 2, doPoints: 0, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: '双触点', diPoints: 2, doPoints: 0, aiPoints: 0, aoPoints: 0, configType: 'static' },
    { name: '单触点', diPoints: 1, doPoints: 0, aiPoints: 0, aoPoints: 0, configType: 'static' },
  ] },
  { id: 'lau', name: 'LAU', description: '报警灯', aliases: [], diPoints: 0, doPoints: 3, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: '红蜂鸣合并', diPoints: 0, doPoints: 2, aiPoints: 0, aoPoints: 0, configType: 'static' },
    { name: '红黄蜂鸣', diPoints: 0, doPoints: 3, aiPoints: 0, aoPoints: 0, configType: 'static' },
    { name: '绿灯独立', diPoints: 0, doPoints: 4, aiPoints: 0, aoPoints: 0, configType: 'static' },
  ] },
  { id: 'test', name: 'TEST', description: '测试按钮', aliases: [], diPoints: 1, doPoints: 0, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'sei', name: SIGNAL_DEVICE_ALIASES.EQ, description: '地震仪', aliases: ['EQ'], diPoints: 4, doPoints: 0, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: 'SW-74', diPoints: 4, doPoints: 0, aiPoints: 1, aoPoints: 0, configType: 'static' },
    { name: 'SW-72', diPoints: 3, doPoints: 0, aiPoints: 1, aoPoints: 0, configType: 'static' },
  ] },
  { id: 'det', name: 'DET', description: '侦测器', aliases: [], diPoints: 0, doPoints: 0, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: '单模拟量', diPoints: 0, doPoints: 0, aiPoints: 1, aoPoints: 0, configType: 'static' },
    { name: '二段干接', diPoints: 1, doPoints: 0, aiPoints: 1, aoPoints: 0, configType: 'static' },
    { name: '一二段干接', diPoints: 2, doPoints: 0, aiPoints: 1, aoPoints: 0, configType: 'static' },
    { name: '一二故障干接', diPoints: 3, doPoints: 0, aiPoints: 1, aoPoints: 0, configType: 'static' },
  ], selectedPresetName: '单模拟量' },
  { id: 'gas-cabinet', name: 'Gas Cabinet', description: '气柜模块\n包含 GC、GR、BSGS、BSGR、Mixer', aliases: ['GC', 'GR', 'BSGS', 'BSGR', 'Mixer'], diPoints: 0, doPoints: 1, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: '仅关断', diPoints: 0, doPoints: 1, aiPoints: 0, aoPoints: 0, configType: 'static' },
    { name: '带故障', diPoints: 1, doPoints: 1, aiPoints: 0, aoPoints: 0, configType: 'static' },
  ] },
  { id: 'vdb', name: 'VDB', description: '气体阀门箱B型', aliases: [], diPoints: 12, doPoints: 8, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: '干接点', diPoints: 4, doPoints: 0, aiPoints: 1, aoPoints: 0, configType: 'dry-contact' },
    { name: '以太网', diPoints: 0, doPoints: 0, aiPoints: 0, aoPoints: 0, configType: 'ethernet' },
  ], inputValves: 2, outputValves: 6, currentConfigType: 'dry-contact', ptMode: 'single', drivePressureLow: true, exhaustInsufficient: true, emo: true, powerFault: true },
  { id: 'vdp', name: 'VDP', description: '气体阀门盘面', aliases: [], diPoints: 5, doPoints: 2, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: '干接点', diPoints: 3, doPoints: 2, aiPoints: 1, aoPoints: 0, configType: 'dry-contact' },
    { name: '以太网', diPoints: 0, doPoints: 2, aiPoints: 0, aoPoints: 0, configType: 'ethernet' },
  ], inputValves: 2, outputValves: 0, currentConfigType: 'dry-contact', ptMode: 'single', drivePressureLow: true, exhaustInsufficient: true, emo: true, powerFault: true },
  { id: 'vmb', name: 'VMB', description: '气体阀门箱', aliases: [], diPoints: 11, doPoints: 7, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: '干接点', diPoints: 4, doPoints: 0, aiPoints: 1, aoPoints: 0, configType: 'dry-contact' },
    { name: '以太网', diPoints: 0, doPoints: 0, aiPoints: 0, aoPoints: 0, configType: 'ethernet' },
  ], inputValves: 1, outputValves: 6, currentConfigType: 'dry-contact', ptMode: 'single', drivePressureLow: true, exhaustInsufficient: true, emo: true, powerFault: true },
  { id: 'vmp', name: 'VMP', description: '气体阀门盘面', aliases: [], diPoints: 0, doPoints: 0, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [
    { name: '干接点', diPoints: 3, doPoints: 1, aiPoints: 1, aoPoints: 0, configType: 'dry-contact' },
    { name: '以太网', diPoints: 0, doPoints: 1, aiPoints: 0, aoPoints: 0, configType: 'ethernet' },
  ], inputValves: 1, outputValves: 0, currentConfigType: 'dry-contact', ptMode: 'single', onlyPT: true, drivePressureLow: true, exhaustInsufficient: true, emo: true, powerFault: true },
  { id: 'vg', name: 'VG', description: '真空负压表\n含别名PSG（部分项目用PSG表示同一设备）', aliases: ['PSG'], diPoints: 1, doPoints: 0, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'heater', name: 'Heater', description: '加热箱', aliases: [], diPoints: 0, doPoints: 0, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'pt', name: 'PT', description: '压力变送器', aliases: [], diPoints: 0, doPoints: 0, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'co2', name: 'CO2', description: '二氧化碳灭火器', aliases: ['ECO2'], diPoints: 3, doPoints: 0, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'scr', name: 'SCR', description: '尾气处理装置', aliases: [], diPoints: 3, doPoints: 0, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'eef', name: SIGNAL_DEVICE_ALIASES.FAN, description: '事故排风', aliases: ['FAN'], diPoints: 0, doPoints: 1, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'pa', name: SIGNAL_DEVICE_ALIASES.PAS, description: '公共广播', aliases: ['PAS'], diPoints: 0, doPoints: 1, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'acs', name: 'ACS', description: '门禁系统', aliases: [], diPoints: 0, doPoints: 1, aiPoints: 0, aoPoints: 0, isCustom: false, presetConfigs: [] },
  { id: 'fm', name: 'FM', description: '流量计', aliases: [], diPoints: 0, doPoints: 0, aiPoints: 1, aoPoints: 0, isCustom: false, presetConfigs: [] },
];

export function normalizeDeviceTypePresets(device: DeviceTypeConfig): DeviceTypeConfig {
  const defaults = PRESET_DEVICE_TYPES.find(preset => preset.id === device.id);
  if (!defaults || device.isCustom) return device;
  const normalized = { ...device, presetConfigs: defaults.presetConfigs };
  const aliases = device.aliases ?? [];
  normalized.aliases = [...aliases, ...defaults.aliases.filter(alias =>
    resolveSignalDeviceAlias(alias) !== alias
    && !aliases.some(saved => saved.toUpperCase().replace(/\s+/g, '') === alias.toUpperCase()),
  )];
  if (defaults.id === 'det') {
    const replacement = device.selectedPresetName === '预一二干接' ? '一二段干接'
      : device.selectedPresetName === '预一二故障干接' || (!device.selectedPresetName && device.diPoints === 4)
        ? '一二故障干接' : undefined;
    const preset = defaults.presetConfigs.find(item => item.name === replacement);
    if (preset) {
      normalized.selectedPresetName = preset.name;
      if (!device.customPoints?.length) normalized.diPoints = preset.diPoints;
    }
  }
  if (defaults.id === 'lau' && device.customPoints?.length && defaults.presetConfigs.some(preset =>
    preset.name === device.selectedPresetName && preset.diPoints === device.diPoints
    && preset.doPoints === device.doPoints && preset.aiPoints === device.aiPoints && preset.aoPoints === device.aoPoints
  )) {
    // 旧版保存内置 LAU 预设时会附带自定义行，遮蔽预设的点位定义。
    normalized.customPoints = [];
  }
  // Upgrade the original VMP defaults while keeping explicitly saved wiring modes.
  if (defaults.id === 'vmp' && device.onlyPT === undefined && !device.selectedPresetName
    && device.currentConfigType === 'dry-contact' && device.ptMode === 'single'
    && device.inputValves === 1 && device.outputValves === 0
    && device.diPoints === 4 && device.doPoints === 1 && device.aiPoints === 1 && device.aoPoints === 0
    && !device.customPoints?.length && !device.extraDi?.length && !device.extraDo?.length
    && !device.extraAi?.length && !device.extraAo?.length) {
    return { ...normalized, onlyPT: true, diPoints: 0, doPoints: 0 };
  }
  return normalized;
}

/**
 * 创建默认设备类型配置
 */
export const createDefaultDeviceType = (name: string): DeviceTypeConfig => ({
  id: `device-${Date.now()}`,
  name,
  description: '',
  aliases: [],
  diPoints: 0,
  doPoints: 0,
  aiPoints: 0,
  aoPoints: 0,
  isCustom: true,
  presetConfigs: [],
  inputValves: 0,
  outputValves: 0,
  secondPower: null,
  doorAlarm: false,
});
