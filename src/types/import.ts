import type { DeviceTypeConfig } from './';
import { resolveSignalDeviceAlias } from './';

export interface ImportedDevice {
  id: string;
  TagName: string;
  comment: string;
  deviceType: string;
  name: string;
  location: string;
  cabinetName: string;
  remark: string;
  presetName?: string;
  /**
   * 当设备备注触发临时点位调整（如 [X]进[Y]出 大于配置时弹窗配置）时，
   * 保存该设备独立的 DeviceTypeConfig 副本，后续点位统计与分配优先使用此配置。
   */
  customConfig?: DeviceTypeConfig;
}

export interface EmptyFieldError {
  type: 'empty';
  rowNumber: number;
  fieldName: string;
}

export interface UnknownDeviceTypeError {
  type: 'unknown_device_type';
  rowNumber: number;
  deviceTypeName: string;
}

export interface UnknownCabinetError {
  type: 'unknown_cabinet';
  rowNumber: number;
  cabinetName: string;
}

export interface InvalidTestButtonError {
  type: 'invalid_test_button';
  rowNumber: number;
  deviceTypeName: string;
}

export interface InvalidExpansionValveError {
  type: 'invalid_expansion_valve';
  rowNumber: number;
  deviceTypeName: string;
}

export interface InvalidValveCountError {
  type: 'invalid_valve_count';
  rowNumber: number;
  deviceTypeName: string;
  remark: string;
}

export interface InvalidPresetRemarkError {
  type: 'invalid_preset_remark';
  rowNumber: number;
  message: string;
}

export interface MixedEquipmentTypeError {
  type: 'mixed_equipment_type';
  rowNumber: number;
  deviceName: string;
  deviceTypeName: string;
  existingDeviceTypeName: string;
  existingRowNumber: number;
}

export type ImportValidationError = EmptyFieldError | UnknownDeviceTypeError | UnknownCabinetError | InvalidTestButtonError | InvalidExpansionValveError | InvalidValveCountError | InvalidPresetRemarkError | MixedEquipmentTypeError;

/**
 * 阀门数量备注解析结果
 * 例如 "2进8出" -> { inputValves: 2, outputValves: 8 }
 */
export interface ValveCountRemark {
  inputValves: number;
  outputValves: number;
  raw: string;
}

export interface ImportValidationResult {
  success: boolean;
  devices: ImportedDevice[];
  errors: ImportValidationError[];
  unknownDeviceTypes: string[];
  unknownCabinets: string[];
  /** 备注标记为"非IO"被跳过的设备列表（不参与点位分配与IO表生成） */
  skippedNonIODevices: ImportedDevice[];
  /** 模板中填写说明/提示行被跳过的行号列表（如第2行） */
  skippedHintRows: number[];
}

export interface CabinetPointRequirement {
  DI: number;
  DO: number;
  AI: number;
  AO: number;
}

export interface CabinetPointAvailable {
  DI: number;
  DO: number;
  AI: number;
  AO: number;
}

export interface OverflowDetail {
  type: 'DI' | 'DO' | 'AI' | 'AO';
  required: number;
  available: number;
  exceeded: number;
}

export interface CabinetOverflowError {
  cabinetName: string;
  errors: OverflowDetail[];
}

export interface OverflowCheckResult {
  success: boolean;
  overflowErrors: CabinetOverflowError[];
  cabinetRequirements: Record<string, CabinetPointRequirement>;
  cabinetAvailabilities: Record<string, CabinetPointAvailable>;
}

export interface DevicePointAllocation {
  cabinetName: string;
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  device: ImportedDevice;
  startPoint: number;
  endPoint: number;
  ioAddresses: string[];
  isNC?: boolean; // DO点位是否使用NC触点
  emoNo?: boolean; // 标记此点位为EMO NO触点，需写入下一个DI模块
  isExpansionValve?: boolean; // 标记此点位为 VMB 扩充口气动阀 AEXP，需高亮 TagName-SCADA 单元格
}

/**
 * 设备类型点位分配优先级（默认值，基于 PRESET_DEVICE_TYPES 初始顺序）
 * 运行时优先级由 configStore.deviceTypes 数组顺序决定
 * 数值越小优先级越高，同种类型点位按此顺序写入 IO 详情表
 *
 * 别名（如 GC/GR/BSGS/BSGR）必须与主名映射到同一优先级，
 * 否则用别名录入的设备会回退到 DEFAULT_PRIORITY(999) 排到最后。
 */
export const DEVICE_TYPE_PRIORITY: Record<string, number> = {
  'Panel':       0,
  'Alarm':       1,
  'EMO_NC':      2,  // EMO常闭触点，优先分配
  'EMO':         2,  // 单触点EMO兼容
  'EMO_NO':      2,  // EMO常开触点，同优先级但排在NC之后
  'LAU':         3,
  'TEST':        4,
  'SEI':         5,
  'DET':         6,
  'Gas Cabinet': 7,
  'GC':          7,  // Gas Cabinet 别名
  'GR':          7,  // Gas Cabinet 别名
  'BSGS':        7,  // Gas Cabinet 别名
  'BSGR':        7,  // Gas Cabinet 别名
  'VDB':         8,
  'VDP':         9,
  'VMB':         10,
  'VMP':         11,
  'VG':          12,
  'PSG':         12, // VG 别名（真空负压表）
  'Heater':      13,
  'PT':          14,
  'CO2':         15,
  'SCR':         16,
  'EEF':         17,
  'PA':          18,
  'ACS':         19,
  'FM':          20,
};

const DEFAULT_PRIORITY = 999;

/**
 * 根据设备类型名称和动态优先级映射获取优先级数值
 * @param deviceType 设备类型名称
 * @param dynamicPriorityMap 可选的动态优先级映射（由 configStore.deviceTypes 顺序生成）
 *                          如果提供，优先使用动态映射；否则回退到静态默认值
 */
export function getDevicePriority(deviceType: string, dynamicPriorityMap?: Record<string, number>): number {
  const canonical = resolveSignalDeviceAlias(deviceType);
  if (dynamicPriorityMap && dynamicPriorityMap[canonical] !== undefined) {
    return dynamicPriorityMap[canonical];
  }
  return DEVICE_TYPE_PRIORITY[canonical] ?? DEFAULT_PRIORITY;
}

export const IMPORT_TEMPLATE_HEADERS = [
  'SN',
  '设备名称',
  '设备注释',
  '设备类型',
  '设备位置',
  '所属盘柜',
  '备注',
] as const;

export const REQUIRED_IMPORT_HEADERS = [
  'SN',
  '设备名称',
  '设备类型',
  '设备位置',
  '所属盘柜',
] as const;
