import * as XLSX from 'xlsx-js-style';
import type { PLCConfig, DeviceTypeConfig, CabinetConfig } from '../../types';
import type {
  ImportedDevice,
  ImportValidationResult,
  ImportValidationError,
  OverflowCheckResult,
  CabinetPointRequirement,
  CabinetPointAvailable,
  CabinetOverflowError,
  OverflowDetail,
  DevicePointAllocation,
  ValveCountRemark,
} from '../../types/import';
import { REQUIRED_IMPORT_HEADERS, getDevicePriority } from '../../types/import';
import { PRESET_DEVICE_TYPES, resolveSignalDeviceAlias } from '../../types';
import type { OccupiedRowMap } from './IOSheetParser';
import { isCommunicationModule } from '../../types';
import { generateDevicePoints, GeneratedPoint, CustomDevicePoint, getCommentLabel } from './TagNameGenerator';
import { applyDevicePreset, resolveDevicePresetRemark } from './DevicePresetRemark';
import { areEquipmentTypesCompatible, normalizeEquipmentIdForConsistency } from './EquipmentTypeConsistency';

export const normalizeDeviceTypeName = (name: string): string => {
  return name.trim().toLowerCase().replace(/\s+/g, '');
};

const normalizeCabinetName = (name: string): string => {
  return name
    .trim()
    .toLowerCase()
    .replace(/-/g, '_')
    .replace(/_+/g, '_');
};

/**
 * 判断设备备注是否标记为"非IO"。
 * 当备注包含"非IO"（不区分大小写、忽略空格）时，该设备不占用 PLC IO 点数，
 * 跳过点位分配与 IO 详情表写入。
 * 支持的写法：非IO、非 IO、非io、非 io、NON-IO 等。
 */
function isNonIODevice(remark: string): boolean {
  return /非\s*i\s*o/i.test(remark);
}

export function hasTestButtonRemark(remark: string): boolean {
  return /带\s*测\s*试\s*按\s*钮/i.test(remark);
}

export function hasExpansionValveRemark(remark: string): boolean {
  return /带\s*扩\s*充\s*口\s*气\s*动\s*阀/i.test(remark);
}

/**
 * 从备注中解析阀门数量配置，如 "2进8出" -> { inputValves: 2, outputValves: 8 }。
 * 支持 0-9 数字，允许在备注任意位置出现。
 */
export function parseValveCountRemark(remark: string): ValveCountRemark | null {
  const match = remark.match(/(\d)\s*进\s*(\d)\s*出/);
  if (!match) return null;
  const inputValves = parseInt(match[1], 10);
  const outputValves = parseInt(match[2], 10);
  return { inputValves, outputValves, raw: match[0] };
}

function hasValveCountRemark(remark: string): boolean {
  return parseValveCountRemark(remark) !== null;
}

function isValveDeviceType(deviceType: string): boolean {
  const normalized = normalizeDeviceTypeName(deviceType);
  return normalized === normalizeDeviceTypeName('VDB')
    || normalized === normalizeDeviceTypeName('VDP')
    || normalized === normalizeDeviceTypeName('VMB');
}

const matchDeviceType = (configName: string, importName: string): boolean => {
  return normalizeDeviceTypeName(configName) === normalizeDeviceTypeName(importName);
};

const matchCabinetName = (configName: string, importName: string): boolean => {
  return normalizeCabinetName(configName) === normalizeCabinetName(importName);
};

export const findMatchingDeviceType = (
  deviceTypes: DeviceTypeConfig[],
  importDeviceType: string
): DeviceTypeConfig | undefined => {
  const canonical = resolveSignalDeviceAlias(importDeviceType);
  if (canonical !== importDeviceType) {
    const preset = deviceTypes.find(dt => !dt.isCustom && matchDeviceType(dt.name, canonical));
    if (preset) return preset;
  }
  // EMO_NC / EMO_NO 回退到 EMO 配置
  const fallbackType = importDeviceType.startsWith('EMO_') ? 'EMO' : importDeviceType;
  return deviceTypes.find((dt) => {
    if (matchDeviceType(dt.name, fallbackType)) return true;
    return dt.aliases.some((alias) => matchDeviceType(alias, fallbackType));
  });
};

export function getImportedDeviceConfig(device: ImportedDevice, baseConfig: DeviceTypeConfig): DeviceTypeConfig {
  const preset = baseConfig.presetConfigs.find(item => item.name === device.presetName);
  return device.customConfig ?? (preset ? applyDevicePreset(baseConfig, preset) : baseConfig);
}

const findMatchingCabinet = (
  cabinets: PLCConfig['cabinets'],
  importCabinetName: string
): PLCConfig['cabinets'][0] | undefined => {
  return cabinets.find((cabinet) => matchCabinetName(cabinet.name, importCabinetName));
};

export class DeviceInfoImporter {
  private configs: PLCConfig[];
  private deviceTypes: DeviceTypeConfig[];
  private oldSheetCabinets: string[];

  constructor(config: PLCConfig | PLCConfig[], deviceTypes: DeviceTypeConfig[], oldSheetCabinets: string[] = []) {
    this.configs = Array.isArray(config) ? config : [config];
    this.deviceTypes = deviceTypes;
    this.oldSheetCabinets = oldSheetCabinets;
  }

  private getCabinetContext(importCabinetName: string): { config: PLCConfig; cabinet: CabinetConfig } | undefined {
    for (const config of this.configs) {
      const cabinet = findMatchingCabinet(config.cabinets, importCabinetName);
      if (cabinet) return { config, cabinet };
    }
    return undefined;
  }

  private getCabinetContexts(): Array<{ config: PLCConfig; cabinet: CabinetConfig }> {
    return this.configs.flatMap((config) =>
      config.cabinets.map((cabinet) => ({ config, cabinet }))
    );
  }

  /**
   * 从当前 deviceTypes 数组顺序生成动态优先级映射
   * 注意：必须同时把每个设备类型的 aliases 也映射到同一优先级，
   * 否则用户在 Excel 中用别名（如 GC/GR/BSGS/BSGR）录入的设备会匹配不到优先级，
   * 回退到 DEFAULT_PRIORITY(999) 而排到错误位置。
   */
  private getDynamicPriorityMap(): Record<string, number> {
    const map: Record<string, number> = {};
    this.deviceTypes.forEach((dt, idx) => {
      map[dt.name] = idx;
      dt.aliases.forEach((alias) => { map[alias] = idx; });
    });
    return map;
  }

  /**
   * 判断设备类型是否为阀门类（VDB/VDP/VMB），用于 [X]进[Y]出 备注校验。
   */
  static isValveDeviceType(deviceType: string): boolean {
    return isValveDeviceType(deviceType);
  }

  /**
   * 解析备注中的阀门数量配置，如 "2进8出"。
   */
  static parseValveCountRemark(remark: string): ValveCountRemark | null {
    return parseValveCountRemark(remark);
  }

  /**
   * 为指定设备构建基于备注的临时阀门配置（含 customPoints）。
   * 适用于：
   * - 备注数量 <= 配置数量：直接作为 customConfig 使用
   * - 备注数量 > 配置数量：作为弹窗初始数据，供用户编辑
   */
  buildCustomValveConfig(device: ImportedDevice, baseConfig: DeviceTypeConfig): DeviceTypeConfig | null {
    const valveRemark = parseValveCountRemark(device.remark);
    if (!valveRemark) return null;

    const hasExpansionValve = hasExpansionValveRemark(device.remark);
    const cl = getCommentLabel(device.name, device.comment);

    const newConfig: DeviceTypeConfig = {
      ...baseConfig,
      inputValves: valveRemark.inputValves,
      outputValves: valveRemark.outputValves,
    };

    // 基于调整后的阀门数量生成点位
    const generatedPoints = generateDevicePoints(device.name, newConfig, device.comment);

    // 若同时存在 "带扩充口气动阀" 备注，追加 AEXP DO 点位（NC）
    if (hasExpansionValve) {
      generatedPoints.push({
        tagName: `${device.name}_AEXP`,
        comment: `${cl}_扩充阀_远程关断`,
        ioType: 'DO',
        isNC: true,
      });
    }

    // 将生成结果转换为 customPoints（去除设备名/注释前缀，便于弹窗编辑）
    const customPoints: CustomDevicePoint[] = generatedPoints.map((p) => {
      const tagNameSuffix = p.tagName.startsWith(`${device.name}_`)
        ? p.tagName.slice(device.name.length + 1)
        : p.tagName;
      const commentPrefix = `${cl}_`;
      const commentSuffix = p.comment.startsWith(commentPrefix)
        ? p.comment.slice(commentPrefix.length)
        : p.comment;
      return {
        tagName: tagNameSuffix,
        comment: commentSuffix,
        ioType: p.ioType,
        isNC: p.isNC,
      };
    });

    newConfig.customPoints = customPoints;
    return newConfig;
  }

  /**
   * 根据用户在弹窗中编辑的 customPoints，生成最终用于该设备的 DeviceTypeConfig。
   */
  createCustomConfigFromPoints(
    device: ImportedDevice,
    baseConfig: DeviceTypeConfig,
    customPoints: CustomDevicePoint[]
  ): DeviceTypeConfig {
    const valveRemark = parseValveCountRemark(device.remark)!;
    return {
      ...baseConfig,
      inputValves: valveRemark.inputValves,
      outputValves: valveRemark.outputValves,
      customPoints,
    };
  }

  /**
   * 获取需要通过弹窗配置阀门点位的设备列表（备注数量 > 配置数量）。
   */
  getDevicesNeedingValvePopup(devices: ImportedDevice[]): ImportedDevice[] {
    return devices.filter((device) => {
      const valveRemark = parseValveCountRemark(device.remark);
      if (!valveRemark) return false;
      if (!isValveDeviceType(device.deviceType)) return false;

      const deviceType = findMatchingDeviceType(this.deviceTypes, device.deviceType);
      if (!deviceType) return false;

      const config = getImportedDeviceConfig(device, deviceType);
      const baseInput = config.inputValves ?? 0;
      const baseOutput = config.outputValves ?? 0;
      return valveRemark.inputValves > baseInput || valveRemark.outputValves > baseOutput;
    });
  }

  /**
   * 生成设备的基础点位（已考虑 customConfig 与 EMO_NC/EMO_NO 拆分）。
   * 不包含 LAU 测试按钮与 VMB 扩充口气动阀的额外点位，由调用方按需追加。
   */
  private getBaseDevicePoints(device: ImportedDevice, deviceType: DeviceTypeConfig): GeneratedPoint[] {
    const effectiveConfig = getImportedDeviceConfig(device, deviceType);
    // EMO_NC/EMO_NO 为拆分后的虚拟设备，需要覆盖配置名以生成单个点位
    const resolvedConfig = !device.customConfig && device.deviceType.startsWith('EMO_')
      ? { ...effectiveConfig, name: device.deviceType as 'EMO_NC' | 'EMO_NO' }
      : effectiveConfig;
    return generateDevicePoints(device.name, resolvedConfig, device.comment);
  }

  /**
   * 计算指定盘柜的总 DI 点位数（从模块配置中统计）
   */
  private countDIPointsForCabinet(cabinet: CabinetConfig): number {
    let totalDI = 0;
    cabinet.stations.forEach((station) => {
      station.slots.forEach((slot) => {
        if (slot.moduleType === 'DI') {
          totalDI += (slot.endAddress - slot.startAddress + 1);
        }
      });
    });
    return totalDI;
  }

  parseExcel(file: File): Promise<ImportValidationResult> {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const data = new Uint8Array(event.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const sheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[sheetName];
          const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];

          const result = this.validateAndParse(jsonData);
          resolve(result);
        } catch (error) {
          resolve({
            success: false,
            devices: [],
            errors: [],
            unknownDeviceTypes: [],
            unknownCabinets: [],
            skippedNonIODevices: [],
            skippedHintRows: [],
          });
        }
      };
      reader.readAsArrayBuffer(file);
    });
  }

  validateAndParse(data: any[][]): ImportValidationResult {
    const devices: ImportedDevice[] = [];
    const skippedNonIODevices: ImportedDevice[] = [];
    const skippedHintRows: number[] = [];
    const errors: ImportValidationError[] = [];
    const unknownDeviceTypes = new Set<string>();
    const unknownCabinets = new Set<string>();
    const equipmentTypes = new Map<string, { type: string; rowNumber: number }>();

    if (data.length === 0) {
      return { success: false, devices, errors, unknownDeviceTypes: [], unknownCabinets: [], skippedNonIODevices, skippedHintRows };
    }

    const headerRow = data[0];
    const headerMap = this.buildHeaderMap(headerRow);

    const missingHeaders = this.checkMissingHeaders(headerMap);
    if (missingHeaders.length > 0) {
      missingHeaders.forEach((header) => {
        errors.push({
          type: 'empty',
          rowNumber: 1,
          fieldName: `缺失必填列: ${header}`,
        });
      });
      return { success: false, devices, errors, unknownDeviceTypes: [], unknownCabinets: [], skippedNonIODevices, skippedHintRows };
    }

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      if (!row || row.every((cell) => cell === undefined || cell === null || cell === '')) {
        continue;
      }

      const rowNumber = i + 1;

      // 跳过模板中的填写提示行（如第2行"唯一序号，如 SN-001（必填）"）
      if (this.isTemplateHintRow(row, headerMap)) {
        skippedHintRows.push(rowNumber);
        continue;
      }

      const device = this.parseRow(row, headerMap, rowNumber, errors, unknownDeviceTypes, unknownCabinets);

      if (device) {
        const equipmentKey = normalizeEquipmentIdForConsistency(device.name);
        const previousType = equipmentTypes.get(equipmentKey);
        if (previousType && !areEquipmentTypesCompatible(previousType.type, device.deviceType)) {
          errors.push({
            type: 'mixed_equipment_type',
            rowNumber,
            deviceName: device.name,
            deviceTypeName: device.deviceType,
            existingDeviceTypeName: previousType.type,
            existingRowNumber: previousType.rowNumber,
          });
        } else if (!previousType) {
          equipmentTypes.set(equipmentKey, { type: device.deviceType, rowNumber });
        }
        // 备注标记为"非IO"的设备：不参与点位分配与 IO 详情表生成，单独收集供提示
        if (isNonIODevice(device.remark)) {
          skippedNonIODevices.push(device);
        } else {
          devices.push(device);
        }
      }
    }

    return {
      success: errors.length === 0,
      devices,
      errors,
      unknownDeviceTypes: Array.from(unknownDeviceTypes),
      unknownCabinets: Array.from(unknownCabinets),
      skippedNonIODevices,
      skippedHintRows,
    };
  }

  /**
   * 判断是否为模板中的填写提示行。
   * 模板第二行通常为列说明（如 SN 列写"唯一序号，如 SN-001（必填）"），
   * 导入时应自动跳过，避免被当作设备数据校验出错。
   */
  private isTemplateHintRow(row: any[], headerMap: Record<string, number>): boolean {
    const snIndex = headerMap['SN'];
    if (snIndex === undefined) return false;
    const snValue = String(row[snIndex] || '').trim();
    if (!snValue) return false;
    // 包含中文提示关键字即视为说明行
    const hintKeywords = ['唯一序号', '设备 TagName', '设备类型名称', '须与系统', '特殊标记', '填写示例', '说明'];
    return /[\u4e00-\u9fa5]/.test(snValue) && hintKeywords.some((kw) => snValue.includes(kw));
  }

  private buildHeaderMap(headerRow: any[]): Record<string, number> {
    const map: Record<string, number> = {};
    headerRow.forEach((cell, index) => {
      if (cell && typeof cell === 'string') {
        map[cell.trim()] = index;
      }
    });
    return map;
  }

  private checkMissingHeaders(headerMap: Record<string, number>): string[] {
    const missing: string[] = [];
    REQUIRED_IMPORT_HEADERS.forEach((header) => {
      if (!(header in headerMap)) {
        missing.push(header);
      }
    });
    return missing;
  }

  private parseRow(
    row: any[],
    headerMap: Record<string, number>,
    rowNumber: number,
    errors: ImportValidationError[],
    unknownDeviceTypes: Set<string>,
    unknownCabinets: Set<string>
  ): ImportedDevice | null {
    const getCell = (header: string): string => {
      const index = headerMap[header];
      return index !== undefined ? (String(row[index] || '').trim()) : '';
    };

    const id = getCell('SN');
    const name = getCell('设备名称');
    const comment = getCell('设备注释');
    const deviceType = getCell('设备类型');
    const location = getCell('设备位置');
    const cabinetName = getCell('所属盘柜');
    const remark = getCell('备注');

    if (!id) {
      errors.push({ type: 'empty', rowNumber, fieldName: 'SN' });
    }
    if (!name) {
      errors.push({ type: 'empty', rowNumber, fieldName: '设备名称' });
    }
    if (!deviceType) {
      errors.push({ type: 'empty', rowNumber, fieldName: '设备类型' });
    }
    if (!location) {
      errors.push({ type: 'empty', rowNumber, fieldName: '设备位置' });
    }
    if (!cabinetName) {
      errors.push({ type: 'empty', rowNumber, fieldName: '所属盘柜' });
    }

    const deviceTypeConfig = findMatchingDeviceType(this.deviceTypes, deviceType);
    if (!deviceTypeConfig) {
      errors.push({ type: 'unknown_device_type', rowNumber, deviceTypeName: deviceType });
      unknownDeviceTypes.add(deviceType);
    }

    const configCabinet = this.getCabinetContext(cabinetName)?.cabinet;
    const oldSheetCabinet = this.oldSheetCabinets.find((name) => matchCabinetName(name, cabinetName));
    if (!configCabinet && !oldSheetCabinet) {
      errors.push({ type: 'unknown_cabinet', rowNumber, cabinetName });
      unknownCabinets.add(cabinetName);
    }

    if (hasTestButtonRemark(remark) && normalizeDeviceTypeName(deviceType) !== normalizeDeviceTypeName('LAU')) {
      errors.push({ type: 'invalid_test_button', rowNumber, deviceTypeName: deviceType });
    }

    if (hasExpansionValveRemark(remark) && normalizeDeviceTypeName(deviceType) !== normalizeDeviceTypeName('VMB')) {
      errors.push({ type: 'invalid_expansion_valve', rowNumber, deviceTypeName: deviceType });
    }

    if (hasValveCountRemark(remark) && !isValveDeviceType(deviceType)) {
      errors.push({ type: 'invalid_valve_count', rowNumber, deviceTypeName: deviceType, remark });
    }

    let presetName: string | undefined;
    if (deviceTypeConfig && !isNonIODevice(remark)) {
      try {
        presetName = resolveDevicePresetRemark(deviceTypeConfig, [remark], this.deviceTypes)?.name;
      } catch (error) {
        errors.push({ type: 'invalid_preset_remark', rowNumber, message: String((error as Error).message) });
      }
    }
    if (errors.some((e) => e.rowNumber === rowNumber)) {
      return null;
    }

    const device: ImportedDevice = {
      id,
      TagName: name,
      comment,
      deviceType,
      name,
      location,
      cabinetName,
      remark,
      presetName,
    };

    // 阀门数量备注：小于等于配置时直接生成裁剪后的临时配置，避免弹窗
    if (hasValveCountRemark(remark) && isValveDeviceType(deviceType)) {
      if (deviceTypeConfig) {
        const config = getImportedDeviceConfig(device, deviceTypeConfig);
        const valveRemark = parseValveCountRemark(remark)!;
        const baseInput = deviceTypeConfig.inputValves ?? 0;
        const baseOutput = deviceTypeConfig.outputValves ?? 0;
        if (valveRemark.inputValves <= baseInput && valveRemark.outputValves <= baseOutput) {
          const customConfig = this.buildCustomValveConfig(device, config);
          if (customConfig) {
            device.customConfig = customConfig;
          }
        }
      }
    }

    return device;
  }

  checkOverflow(devices: ImportedDevice[], occupiedSlots?: OccupiedRowMap): OverflowCheckResult {
    const cabinetContexts = this.getCabinetContexts();
    const cabinetPointRequirements = this.calculatePointRequirements(devices);
    const cabinetAvailablePoints = this.calculateAvailablePoints(cabinetContexts);

    const overflowErrors: CabinetOverflowError[] = [];

    Object.entries(cabinetPointRequirements).forEach(([cabinetKey, requirements]) => {
      const available = cabinetAvailablePoints[cabinetKey];
      if (!available) return;

      const cabinetErrors: OverflowDetail[] = [];

      // 扣减已占用点数
      const cabinetConfig = cabinetContexts.find(
        ({ cabinet }) => normalizeCabinetName(cabinet.name) === cabinetKey
      )?.cabinet;
      const cabinetOccupied = occupiedSlots?.[cabinetConfig?.name || ''];

      ['DI', 'DO', 'AI', 'AO'].forEach((type) => {
        const req = requirements[type as keyof typeof requirements];
        const occupiedCount = cabinetOccupied?.[type as 'DI' | 'DO' | 'AI' | 'AO']?.size || 0;
        const avail = available[type as keyof typeof available] - occupiedCount;
        if (req > avail) {
          cabinetErrors.push({
            type: type as 'DI' | 'DO' | 'AI' | 'AO',
            required: req,
            available: avail,
            exceeded: req - avail,
          });
        }
      });

      const displayName = cabinetConfig?.name || cabinetKey;

      if (cabinetErrors.length > 0) {
        overflowErrors.push({
          cabinetName: displayName,
          errors: cabinetErrors,
        });
      }
    });

    return {
      success: overflowErrors.length === 0,
      overflowErrors,
      cabinetRequirements: cabinetPointRequirements,
      cabinetAvailabilities: cabinetAvailablePoints,
    };
  }

  /**
   * 基于旧 IO 表自身行数计算的空点位，校验新导入设备是否可放入。
   * 与 checkOverflow 不同：这里以旧表实际空位为准，而不是当前配置容量。
   */
  checkOldSheetOverflow(
    devices: ImportedDevice[],
    emptyPoints: Record<string, { DI: number; DO: number; AI: number; AO: number }>,
  ): OverflowCheckResult {
    const cabinetPointRequirements = this.calculatePointRequirements(devices);
    const overflowErrors: CabinetOverflowError[] = [];

    // emptyPoints 的 key 是原始盘柜名（如 sheet 名），需要标准化后才能与 cabinetKey 匹配
    const normalizedEmptyPoints: Record<string, { DI: number; DO: number; AI: number; AO: number }> = {};
    const normalizedToOriginalName: Record<string, string> = {};
    Object.entries(emptyPoints).forEach(([name, points]) => {
      const key = normalizeCabinetName(name);
      normalizedEmptyPoints[key] = points;
      normalizedToOriginalName[key] = name;
    });

    Object.entries(cabinetPointRequirements).forEach(([cabinetKey, requirements]) => {
      const available = normalizedEmptyPoints[cabinetKey];
      if (!available) return;

      const cabinetErrors: OverflowDetail[] = [];
      const cabinetConfig = this.getCabinetContext(cabinetKey)?.cabinet;

      ['DI', 'DO', 'AI', 'AO'].forEach((type) => {
        const req = requirements[type as keyof typeof requirements];
        const avail = available[type as 'DI' | 'DO' | 'AI' | 'AO'];
        if (req > avail) {
          cabinetErrors.push({
            type: type as 'DI' | 'DO' | 'AI' | 'AO',
            required: req,
            available: avail,
            exceeded: req - avail,
          });
        }
      });

      const displayName = cabinetConfig?.name || normalizedToOriginalName[cabinetKey] || cabinetKey;

      if (cabinetErrors.length > 0) {
        overflowErrors.push({
          cabinetName: displayName,
          errors: cabinetErrors,
        });
      }
    });

    return {
      success: overflowErrors.length === 0,
      overflowErrors,
      cabinetRequirements: cabinetPointRequirements,
      cabinetAvailabilities: emptyPoints,
    };
  }

  private calculatePointRequirements(devices: ImportedDevice[]): Record<string, CabinetPointRequirement> {
    const devicesByCabinet = devices.reduce((acc, device) => {
      const key = normalizeCabinetName(device.cabinetName);
      if (!acc[key]) acc[key] = [];
      acc[key].push(device);
      return acc;
    }, {} as Record<string, ImportedDevice[]>);

    const cabinetPointRequirements: Record<string, CabinetPointRequirement> = {};

    Object.entries(devicesByCabinet).forEach(([cabinetName, devices]) => {
      const cabinet = this.getCabinetContext(cabinetName)?.cabinet;
      const actualCabinetName = cabinet?.name || cabinetName;
      const requirements: CabinetPointRequirement = { DI: 0, DO: 0, AI: 0, AO: 0 };

      // 先计算 Panel 设备占用的点位（自动生成，不需要导入）
      const panelConfig = this.deviceTypes.find(dt => dt.name === 'Panel');
      if (panelConfig) {
        const panelPoints = generateDevicePoints(actualCabinetName, panelConfig);
        panelPoints.forEach(p => { requirements[p.ioType]++; });
      }

      devices.forEach((device) => {
        const deviceType = findMatchingDeviceType(this.deviceTypes, device.deviceType);
        if (!deviceType) return;

        // Panel 设备在 generatePanelAllocations 中自动处理，跳过
        if (deviceType.name === 'Panel') return;

        // 使用设备实际生成的点位统计（已考虑 customConfig、EMO 拆分等）
        const generatedPoints = this.getBaseDevicePoints(device, deviceType);
        generatedPoints.forEach((p) => { requirements[p.ioType]++; });

        // LAU 测试按钮：未使用 customConfig 时额外追加 1 个 TEST DI 点位
        if (!device.customConfig && deviceType.name === 'LAU' && hasTestButtonRemark(device.remark)) {
          requirements.DI += 1;
        }

        // VMB 扩充口气动阀：未使用 customConfig 时额外追加 1 个 AEXP DO 点位
        if (!device.customConfig && deviceType.name === 'VMB' && hasExpansionValveRemark(device.remark)) {
          requirements.DO += 1;
        }
      });

      cabinetPointRequirements[cabinetName] = requirements;
    });

    return cabinetPointRequirements;
  }

  private calculateAvailablePoints(
    cabinetContexts: Array<{ config: PLCConfig; cabinet: CabinetConfig }>
  ): Record<string, CabinetPointAvailable> {
    const cabinetAvailablePoints: Record<string, CabinetPointAvailable> = {};

    cabinetContexts.forEach(({ config, cabinet }) => {
      if (cabinet.isCPUOnly) return;

      const cabinetKey = normalizeCabinetName(cabinet.name);
      const available: CabinetPointAvailable = { DI: 0, DO: 0, AI: 0, AO: 0 };

      cabinet.stations.forEach((station) => {
        station.slots.forEach((slot) => {
          if (isCommunicationModule(slot.moduleType)) return;

          const moduleType = slot.moduleType as 'DI' | 'DO' | 'AI' | 'AO';
          const moduleSize = this.getModuleSize(config, moduleType);
          available[moduleType] += moduleSize;
        });
      });

      cabinetAvailablePoints[cabinetKey] = available;
    });

    return cabinetAvailablePoints;
  }

  private getModuleSize(config: PLCConfig, ioType: string): number {
    switch (ioType) {
      case 'DI':
        return config.diModuleSize;
      case 'DO':
        return config.doModuleSize;
      case 'AI':
        return config.aiModuleSize;
      case 'AO':
        return config.aoModuleSize;
      default:
        return 32;
    }
  }

  allocatePoints(devices: ImportedDevice[], occupiedSlots?: OccupiedRowMap): DevicePointAllocation[] {
    const allocations: DevicePointAllocation[] = [];

    const devicesByCabinet = devices.reduce((acc, device) => {
      const key = normalizeCabinetName(device.cabinetName);
      if (!acc[key]) acc[key] = [];
      acc[key].push(device);
      return acc;
    }, {} as Record<string, ImportedDevice[]>);

    Object.entries(devicesByCabinet).forEach(([cabinetKey, devices]) => {
      const cabinet = this.getCabinetContext(cabinetKey)?.cabinet;
      if (!cabinet || cabinet.isCPUOnly) return;

      // 计算该盘柜 Panel 设备占用的点位数，从该偏移量开始分配
      const panelConfig = this.deviceTypes.find(dt => dt.name === 'Panel');
      const panelPointCounts = { DI: 0, DO: 0, AI: 0, AO: 0 };
      if (panelConfig) {
        const panelPoints = generateDevicePoints(cabinet.name, panelConfig);
        panelPoints.forEach(p => { panelPointCounts[p.ioType]++; });
      }

      const pointCounters = { ...panelPointCounts };

      // 获取该盘柜的已占用行位图（如有）
      const cabinetOccupied = occupiedSlots?.[cabinet.name];

      // 跳过已占用索引的辅助函数
      const getNextAvailable = (ioType: 'DI' | 'DO' | 'AI' | 'AO'): number => {
        const occupied = cabinetOccupied?.[ioType];
        while (occupied?.has(pointCounters[ioType])) {
          pointCounters[ioType]++;
        }
        return pointCounters[ioType];
      };

      // 初始化时跳过已占用的 Panel 点位之后的空位
      if (cabinetOccupied) {
        (['DI', 'DO', 'AI', 'AO'] as const).forEach((ioType) => {
          getNextAvailable(ioType);
        });
      }

      // 按设备类型优先级排序，优先级高的先分配点位
      const priorityMap = this.getDynamicPriorityMap();

      // 判断该 cabinet 是否有多个 DI slot（多于一个时才需要 EMO NC/NO 分离）
      let diSlotCount = 0;
      cabinet.stations.forEach((station) => {
        station.slots.forEach((slot) => {
          if (slot.moduleType === 'DI') diSlotCount++;
        });
      });
      const needsEmoSeparation = diSlotCount > 1;

      // EMO 双触点拆分：将每个 EMO 拆为 _NC 和 _NO 两个虚拟设备
      // NC 保持原优先级先分配，NO 延后分配自然落入下一个 DI 模块
      // 仅当该 cabinet 有多个 DI slot 时才拆分，单 DI slot 时保持原样
      const expandedDevices: ImportedDevice[] = [];
      // 记录设备点位表中的原始行序。类型优先级相同的设备保留该顺序，
      // 使同一盘柜内的点位分配顺序与设备点位表一致。
      const sourceOrder = new Map<ImportedDevice, number>();
      devices.forEach((device, index) => {
        if (needsEmoSeparation && normalizeDeviceTypeName(device.deviceType) === 'emo') {
          const emoConfig = findMatchingDeviceType(this.deviceTypes, 'EMO');
          const points = emoConfig && this.getBaseDevicePoints(device, emoConfig);
          if (points?.length === 2 && points[0].ioType === 'DI' && points[1].ioType === 'DI' &&
            points[0].tagName === `${device.name}_NC` && points[1].tagName === `${device.name}_NO` &&
            !getImportedDeviceConfig(device, emoConfig).customPoints?.length) {
            // 双触点 EMO：拆成 NC 设备和 NO 设备
            const ncDevice = {
              ...device,
              id: `${device.id}_NC`,
              deviceType: 'EMO_NC',
            };
            const noDevice = {
              ...device,
              id: `${device.id}_NO`,
              deviceType: 'EMO_NO',
            };
            expandedDevices.push(ncDevice, noDevice);
            sourceOrder.set(ncDevice, index);
            sourceOrder.set(noDevice, index);
            return;
          }
        }
        expandedDevices.push(device);
        sourceOrder.set(device, index);
      });

      const sortedDevices = expandedDevices.sort((a, b) => {
        const priorityA = getDevicePriority(a.deviceType, priorityMap);
        const priorityB = getDevicePriority(b.deviceType, priorityMap);
        if (priorityA !== priorityB) return priorityA - priorityB;
        // EMO_NO 排在同优先级的最后（让所有 NC 先分配完）
        if (a.deviceType === 'EMO_NO' && b.deviceType !== 'EMO_NO') return 1;
        if (b.deviceType === 'EMO_NO' && a.deviceType !== 'EMO_NO') return -1;
        // 同类型按设备点位表中的原始行顺序保持稳定。
        return (sourceOrder.get(a) ?? Number.MAX_SAFE_INTEGER) - (sourceOrder.get(b) ?? Number.MAX_SAFE_INTEGER);
      });

      sortedDevices.forEach((device) => {
        const deviceType = findMatchingDeviceType(this.deviceTypes, device.deviceType);
        if (!deviceType) return;

        // 使用 TagNameGenerator 生成每个点位的标签名和注释
        // 已统一在 getBaseDevicePoints 中处理 customConfig 与 EMO_NC/EMO_NO 拆分
        const generatedPoints = this.getBaseDevicePoints(device, deviceType);

        if (generatedPoints.length > 0) {
          // 按IO类型分组
          const pointsByType: Record<string, GeneratedPoint[]> = { DI: [], DO: [], AI: [], AO: [] };
          generatedPoints.forEach(p => {
            pointsByType[p.ioType].push(p);
          });

          ['DI', 'DO', 'AI', 'AO'].forEach((ioType) => {
            const points = pointsByType[ioType];
            if (points.length === 0) return;

            points.forEach((point) => {
              const startP = getNextAvailable(ioType as 'DI' | 'DO' | 'AI' | 'AO');
              const isEmoNo = device.deviceType === 'EMO_NO';

              allocations.push({
                cabinetName: cabinet.name,
                ioType: ioType as 'DI' | 'DO' | 'AI' | 'AO',
                device: {
                  ...device,
                  TagName: point.tagName,
                  comment: point.comment,
                },
                startPoint: startP,
                endPoint: startP,
                ioAddresses: [],
                isNC: point.isNC,
                emoNo: isEmoNo, // 标记：injectDeviceData 会将此点写入下一个 slot
              });

              // EMO_NO 不消耗 startPoint（它的实际写入位置由 injectDeviceData 决定）
              // 这样其他设备不会留下空行
              if (!isEmoNo) {
                pointCounters[ioType as keyof typeof pointCounters]++;
              }
            });
          });

          // LAU 测试按钮：未使用 customConfig 时额外追加 1 个 TEST DI 点位
          if (!device.customConfig && deviceType.name === 'LAU' && hasTestButtonRemark(device.remark)) {
            const testDeviceType = findMatchingDeviceType(this.deviceTypes, 'TEST');
            if (testDeviceType) {
              const testPoints = generateDevicePoints(device.name, testDeviceType, device.comment);
              testPoints.forEach((point) => {
                const startP = getNextAvailable(point.ioType);
                allocations.push({
                  cabinetName: cabinet.name,
                  ioType: point.ioType,
                  device: {
                    ...device,
                    deviceType: 'TEST',
                    TagName: point.tagName,
                    comment: point.comment,
                  },
                  startPoint: startP,
                  endPoint: startP,
                  ioAddresses: [],
                });
                pointCounters[point.ioType]++;
              });
            }
          }

          // VMB 扩充口气动阀：未使用 customConfig 时额外追加 1 个 AEXP DO 点位
          if (!device.customConfig && deviceType.name === 'VMB' && hasExpansionValveRemark(device.remark)) {
            const startP = getNextAvailable('DO');
            const cl = device.comment && device.comment.trim() ? device.comment.trim() : device.name;
            allocations.push({
              cabinetName: cabinet.name,
              ioType: 'DO',
              device: {
                ...device,
                TagName: `${device.name}_AEXP`,
                comment: `${cl}_扩充阀_远程关断`,
              },
              startPoint: startP,
              endPoint: startP,
              ioAddresses: [],
              isNC: true,
              isExpansionValve: true,
            });
            pointCounters.DO++;
          }
        } else {
          // 如果生成器没有返回点位，回退到基于点数的方式
          if (deviceType.diPoints > 0) {
            const startP = getNextAvailable('DI');
            allocations.push({
              cabinetName: cabinet.name,
              ioType: 'DI',
              device,
              startPoint: startP,
              endPoint: startP + deviceType.diPoints - 1,
              ioAddresses: [],
            });
            pointCounters.DI = startP + deviceType.diPoints;
          }

          if (deviceType.doPoints > 0) {
            const startP = getNextAvailable('DO');
            allocations.push({
              cabinetName: cabinet.name,
              ioType: 'DO',
              device,
              startPoint: startP,
              endPoint: startP + deviceType.doPoints - 1,
              ioAddresses: [],
            });
            pointCounters.DO = startP + deviceType.doPoints;
          }

          if (deviceType.aiPoints > 0) {
            const startP = getNextAvailable('AI');
            allocations.push({
              cabinetName: cabinet.name,
              ioType: 'AI',
              device,
              startPoint: startP,
              endPoint: startP + deviceType.aiPoints - 1,
              ioAddresses: [],
            });
            pointCounters.AI = startP + deviceType.aiPoints;
          }

          if (deviceType.aoPoints > 0) {
            const startP = getNextAvailable('AO');
            allocations.push({
              cabinetName: cabinet.name,
              ioType: 'AO',
              device,
              startPoint: startP,
              endPoint: startP + deviceType.aoPoints - 1,
              ioAddresses: [],
            });
            pointCounters.AO = startP + deviceType.aoPoints;
          }
        }
      });
    });

    return allocations;
  }

  static downloadImportTemplate(deviceTypes: readonly DeviceTypeConfig[] = PRESET_DEVICE_TYPES): void {
    // ===== 通用样式定义 =====
    const borderStyle = {
      top: { style: 'thin' as const, color: { rgb: 'FF000000' } },
      bottom: { style: 'thin' as const, color: { rgb: 'FF000000' } },
      left: { style: 'thin' as const, color: { rgb: 'FF000000' } },
      right: { style: 'thin' as const, color: { rgb: 'FF000000' } },
    };

    const headerStyle = {
      font: { name: 'Microsoft YaHei', bold: true, color: { rgb: 'FFFFFFFF' }, sz: 11 },
      fill: { fgColor: { rgb: 'FF1E4D8C' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const },
      border: borderStyle,
    };

    const hintStyle = {
      font: { name: 'Microsoft YaHei', italic: true, color: { rgb: 'FF666666' }, sz: 9 },
      fill: { fgColor: { rgb: 'FFF5F5F5' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: true },
      border: borderStyle,
    };

    const normalExampleStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: borderStyle,
    };

    const aliasExampleStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFE3F2FD' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: borderStyle,
    };

    const nonIoStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFFF3CD' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: borderStyle,
    };

    const testButtonStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFD4EDDA' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: borderStyle,
    };

    const expansionValveStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFFFFF99' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: borderStyle,
    };

    const valveCountStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF000000' } },
      fill: { fgColor: { rgb: 'FFE0F7FA' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: borderStyle,
    };

    const sectionTitleStyle = {
      font: { name: 'Microsoft YaHei', bold: true, sz: 12, color: { rgb: 'FF1E4D8C' } },
      fill: { fgColor: { rgb: 'FFE8F0FE' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const },
      border: borderStyle,
    };

    const tableHeaderStyle = {
      font: { name: 'Microsoft YaHei', bold: true, color: { rgb: 'FFFFFFFF' }, sz: 10 },
      fill: { fgColor: { rgb: 'FF4A6FA5' } },
      alignment: { horizontal: 'center' as const, vertical: 'center' as const, wrapText: true },
      border: borderStyle,
    };

    const tableCellStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF000000' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const, wrapText: true },
      border: borderStyle,
    };

    const warningStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF842029' } },
      fill: { fgColor: { rgb: 'FFF8D7DA' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const, wrapText: true },
      border: borderStyle,
    };

    const noteStyle = {
      font: { name: 'Microsoft YaHei', sz: 10, color: { rgb: 'FF664D03' } },
      fill: { fgColor: { rgb: 'FFFFF3CD' } },
      alignment: { horizontal: 'left' as const, vertical: 'center' as const, wrapText: true },
      border: borderStyle,
    };

    // ===== Sheet1: 设备信息录入（含示例） =====
    const headers = [
      'SN',
      '设备名称',
      '设备注释',
      '设备类型',
      '设备位置',
      '所属盘柜',
      '备注',
    ];

    const hints = [
      '唯一序号，如 SN-001（必填）',
      '设备 TagName，用于生成点位标签（必填）',
      '设备中文名/描述，如"气体阀门箱B型"',
      '设备类型名称或别名，见说明页（必填）',
      '设备安装位置，如"1号厂房"（必填）',
      '须与系统中已配置的盘柜名称完全一致（必填）',
      '设备预设名（如红蜂鸣合并）或预设：名称。可用顿号与其他备注组合，见说明页。',
    ];

    const exampleData: string[][] = [
      ['SN-001', 'VDB-B01', '气体阀门箱B型', 'VDB', '1号厂房', 'CS-GMS-TEST-RIO-PANEL-01', ''],
      ['SN-002', 'DET-A01', '探测器', 'DET', '2号厂房', 'CS-GMS-TEST-RIO-PANEL-02', ''],
      ['SN-003', 'ALM-001', '报警点位', 'Alarm', '电气间', 'CS-GMS-TEST-PLC-PANEL-01', ''],
      ['SN-004', 'PSG-01', '真空负压表', 'PSG', '泵房', 'CS-GMS-TEST-RIO-PANEL-01', 'PSG为VG别名'],
      ['SN-005', 'LAU-01', '报警灯', 'LAU', '车间', 'CS-GMS-TEST-PLC-PANEL-01', '红蜂鸣合并、带测试按钮'],
      ['SN-006', 'LAU-02', '现场指示灯', 'LAU', '车间', 'CS-GMS-TEST-PLC-PANEL-01', '非IO'],
      ['SN-007', 'VMB-01', '气体阀门箱', 'VMB', '1号厂房', 'CS-GMS-TEST-RIO-PANEL-01', '带扩充口气动阀'],
      ['SN-008', 'VDB-B02', '气体阀门箱B型', 'VDB', '1号厂房', 'CS-GMS-TEST-RIO-PANEL-01', '1进4出'],
      ['SN-009', 'VMB-02', '气体阀门箱', 'VMB', '1号厂房', 'CS-GMS-TEST-RIO-PANEL-01', '带扩充口气动阀、2进8出'],
    ];

    const worksheetData = [headers, hints, ...exampleData];
    const worksheet = XLSX.utils.aoa_to_sheet(worksheetData);

    worksheet['!cols'] = [
      { wch: 12 },
      { wch: 20 },
      { wch: 24 },
      { wch: 16 },
      { wch: 16 },
      { wch: 38 },
      { wch: 28 },
    ];

    // 设置行高
    worksheet['!rows'] = [
      { hpt: 22 }, // 表头
      { hpt: 32 }, // 填写提示（自动换行）
      { hpt: 20 },
      { hpt: 20 },
      { hpt: 20 },
      { hpt: 20 },
      { hpt: 20 },
      { hpt: 20 },
      { hpt: 20 },
      { hpt: 20 },
      { hpt: 20 },
    ];

    // 应用表头样式
    headers.forEach((_, idx) => {
      const cellRef = XLSX.utils.encode_cell({ r: 0, c: idx });
      if (worksheet[cellRef]) worksheet[cellRef].s = headerStyle;
    });

    // 应用填写提示样式
    hints.forEach((_, idx) => {
      const cellRef = XLSX.utils.encode_cell({ r: 1, c: idx });
      if (worksheet[cellRef]) worksheet[cellRef].s = hintStyle;
    });

    // 应用示例行样式
    exampleData.forEach((row, rIdx) => {
      const actualRow = rIdx + 2;
      let rowStyle = normalExampleStyle;
      if (row[6] && /非\s*i\s*o/i.test(row[6])) {
        rowStyle = nonIoStyle;
      } else if (row[6] && /带\s*测\s*试\s*按\s*钮/i.test(row[6])) {
        rowStyle = testButtonStyle;
      } else if (row[6] && /带\s*扩\s*充\s*口\s*气\s*动\s*阀/i.test(row[6])) {
        rowStyle = expansionValveStyle;
      } else if (row[6] && /\d\s*进\s*\d\s*出/i.test(row[6])) {
        rowStyle = valveCountStyle;
      } else if (row[6] && /别名/i.test(row[6])) {
        rowStyle = aliasExampleStyle;
      }
      row.forEach((_, cIdx) => {
        const cellRef = XLSX.utils.encode_cell({ r: actualRow, c: cIdx });
        if (worksheet[cellRef]) worksheet[cellRef].s = rowStyle;
      });
    });

    // ===== Sheet2: 填写说明与设备类型参考 =====
    const guideRows: string[][] = [];
    let currentRow = 0;

    const pad8 = (cells: string[]): string[] => {
      const arr = [...cells];
      while (arr.length < 8) arr.push('');
      return arr.slice(0, 8);
    };

    // 记录每个章节的实际行号范围，用于动态生成合并单元格
    const sections: { title: string; titleRow: number; headerRow: number | null; dataStart: number | null; dataEnd: number | null }[] = [];

    const startSection = (title: string) => {
      const titleRow = currentRow;
      guideRows.push(pad8([title]));
      currentRow++;
      sections.push({ title, titleRow, headerRow: null, dataStart: null, dataEnd: null });
      return sections[sections.length - 1];
    };

    const addTableHeader = (section: typeof sections[0], cols: string[]) => {
      section.headerRow = currentRow;
      guideRows.push(pad8(cols));
      currentRow++;
    };

    const addTableRow = (section: typeof sections[0], cells: string[]) => {
      const rowIndex = currentRow;
      if (section.dataStart === null) section.dataStart = rowIndex;
      section.dataEnd = rowIndex;
      guideRows.push(pad8(cells));
      currentRow++;
      return rowIndex;
    };

    const addEmptyRow = () => {
      guideRows.push(pad8([]));
      currentRow++;
    };

    // 大标题
    guideRows.push(pad8(['设备信息导入模板 - 填写说明']));
    currentRow++;
    addEmptyRow();

    // 一、各列填写规范
    const section1 = startSection('一、各列填写规范');
    addTableHeader(section1, ['列名', '是否必填', '填写示例', '', '', '说明', '', '']);
    const columnSpecs = [
      ['SN', '必填', 'SN-001', '', '', '唯一序号，建议按 SN-001、SN-002 递增。不可重复。', '', ''],
      ['设备名称', '必填', 'VDB-B01', '', '', '设备 TagName，将用于生成 IO 点位名称（如 VDB-B01_DI_00）。', '', ''],
      ['设备注释', '选填', '气体阀门箱B型', '', '', '设备中文描述，会写入 IO 详情表的 Description 列。', '', ''],
      ['设备类型', '必填', 'VDB / Gas Cabinet / GC', '', '', '支持设备类型名称或别名。具体见下方设备类型参考表。', '', ''],
      ['设备位置', '必填', '1号厂房 / 电气间', '', '', '设备安装位置，会写入 Location 列。', '', ''],
      ['所属盘柜', '必填', 'CS-GMS-TEST-RIO-PANEL-01', '', '', '必须与系统中配置的盘柜名称完全一致（含大小写、连字符、空格）。', '', ''],
      ['备注', '选填', '红蜂鸣合并、带测试按钮', '', '', '填写该设备类型的预设名称或「预设：名称」。每台只可选一个。可用顿号组合其他备注。空白使用设备类型当前配置。', '', ''],
    ];
    columnSpecs.forEach((row) => addTableRow(section1, row));
    addEmptyRow();

    // 二、设备写入优先级
    const section2 = startSection('二、设备写入优先级（数值越小越靠前）');
    addTableHeader(section2, ['优先级', '设备类型', '说明', '', '', '', '', '']);
    const priorityRows = [
      ['0', 'Panel', '盘柜自带点位（报警/开门/温度），每个盘柜自动生成', '', '', '', '', ''],
      ['1', 'Alarm', '报警设备', '', '', '', '', ''],
      ['2', 'EMO', '急停设备', '', '', '', '', ''],
      ['3', 'LAU', '报警灯/指示灯', '', '', '', '', ''],
      ['4', 'TEST', 'LAU 带测试按钮时自动生成的测试按钮点位', '', '', '', '', ''],
      ['...', '...', '其他设备类型依次排列', '', '', '', '', ''],
      ['20', 'FM', '流量计等，最后写入', '', '', '', '', ''],
    ];
    priorityRows.forEach((row) => addTableRow(section2, row));
    addTableRow(section2, ['', '', '别名设备（如 GC/GR/BSGS/BSGR → Gas Cabinet）会自动映射到同一优先级', '', '', '', '', '']);
    addEmptyRow();

    // 三、"非IO"设备规则
    const section3 = startSection('三、"非IO"设备规则');
    addTableHeader(section3, ['项目', '说明', '', '', '', '', '', '']);
    addTableRow(section3, ['识别方式', '备注列包含"非IO"即可（不区分大小写、忽略空格，如"非IO"、"非 IO"、"非io"）', '', '', '', '', '', '']);
    addTableRow(section3, ['处理方式', '该设备不占用 PLC IO 点数，不参与点位分配，不写入 IO 详情表', '', '', '', '', '', '']);
    addTableRow(section3, ['典型场景', '现场仅做显示/记录、不接入 PLC 的设备，如部分指示灯、本地仪表', '', '', '', '', '', '']);
    addEmptyRow();

    // 四、LAU"带测试按钮"规则
    const section4 = startSection('四、LAU"带测试按钮"规则');
    addTableHeader(section4, ['项目', '说明', '', '', '', '', '', '']);
    addTableRow(section4, ['适用设备', '仅 LAU 设备可在备注中填写"带测试按钮"', '', '', '', '', '', '']);
    addTableRow(section4, ['生成结果', '系统会基于该 LAU 设备信息额外生成 1 个 TEST 类型的 DI 点位', '', '', '', '', '', '']);
    addTableRow(section4, ['点位命名', '生成的 TEST 点位 TagName 为"设备名称_TEST"，注释为"设备注释_测试按钮"', '', '', '', '', '', '']);
    addTableRow(section4, ['填写示例', '设备类型=LAU，设备名称=LAU-01，备注=带测试按钮', '', '', '', '', '', '']);
    addTableRow(section4, ['限制', '其他设备类型填写"带测试按钮"将被视为验证错误，无法导入', '', '', '', '', '', '']);
    addEmptyRow();

    // 五、设备类型参考表（预设）
    const section5 = startSection('五、设备类型参考表（预设）');
    addTableHeader(section5, ['设备类型 / 别名', 'DI', 'DO', 'AI', 'AO', '说明', '', '']);
    deviceTypes.forEach((dt) => {
      const names = dt.aliases.length > 0 ? `${dt.name}\n（别名：${dt.aliases.join(' / ')}）` : dt.name;
      const desc = [(dt.description || '').split('\n')[0], dt.presetConfigs.map(preset => preset.name).join(' / ')].filter(Boolean).join('\n');
      addTableRow(section5, [names, String(dt.diPoints), String(dt.doPoints), String(dt.aiPoints), String(dt.aoPoints), desc, '', '']);
    });
    addEmptyRow();

    // 六、注意事项
    const section6 = startSection('六、注意事项');
    const noteRows = [
      ['1、导入前请先在系统中配置好 PLC、盘柜、站点和模块，否则无法匹配盘柜或计算点位容量。', '', '', '', '', '', '', ''],
      ['2、所属盘柜名称支持标准化匹配：忽略大小写、连字符（-）与下划线（_）差异，但空格和拼写错误仍会导致匹配失败。', '', '', '', '', '', '', ''],
      ['3、同一盘柜内设备先按设备类型配置顺序排序；同一种设备类型按设备点位表中的原始行顺序分配 IO 地址。', '', '', '', '', '', '', ''],
      ['4、若导入后提示"点位溢出"，请检查对应盘柜的 DI/DO/AI/AO 模块容量；IO新增按当前配置容量扣除旧占用后校验。', '', '', '', '', '', '', ''],
      ['5、Sheet1 为录入页，请勿修改表头行；Sheet2 为说明参考，无需填写。', '', '', '', '', '', '', ''],
      ['6、旧 IO 表仅在“IO新增”功能中导入；生成并检查模块配置后，再导入新增设备并校验当前配置的空余点位。', '', '', '', '', '', '', ''],
      ['7、VMB 设备备注填写"带扩充口气动阀"时，额外生成 1 个 AEXP 类型 DO 点位（NC），TagName-SCADA 列高亮黄色。', '', '', '', '', '', '', ''],
      ['8、VDB/VDP/VMB 设备备注填写"[X]进[Y]出"可调整阀门数量；小于等于配置时自动裁剪，大于配置时会弹出点位配置窗口。', '', '', '', '', '', '', ''],
    ];
    noteRows.forEach((row) => addTableRow(section6, row));
    addEmptyRow();

    // 七、常见错误
    const section7 = startSection('七、常见错误及处理方法');
    addTableHeader(section7, ['错误类型', '原因', '', '', '', '解决方法', '', '']);
    const errorRows = [
      ['未知设备类型', '设备类型名称/别名在系统中不存在', '', '', '', '在"设备类型配置"中添加该类型，或检查拼写', '', ''],
      ['未知盘柜', '所属盘柜名称与系统配置不一致', '', '', '', '复制系统中的盘柜名称，注意大小写和连字符', '', ''],
      ['LAU 带测试按钮错误', '非 LAU 设备填写了"带测试按钮"', '', '', '', '删除该备注或修改设备类型为 LAU', '', ''],
      ['VMB 带扩充口气动阀错误', '非 VMB 设备填写了"带扩充口气动阀"', '', '', '', '删除该备注或修改设备类型为 VMB', '', ''],
      ['阀门数量备注错误', '非 VDB/VDP/VMB 设备填写了"[X]进[Y]出"', '', '', '', '删除该备注或修改设备类型为 VDB/VDP/VMB', '', ''],
      ['必填字段为空', 'SN、设备名称、设备类型、设备位置、所属盘柜任一为空', '', '', '', '补全必填字段后重新导入', '', ''],
      ['点位溢出', '某盘柜新增设备所需 IO 点数超过当前配置容量扣除旧占用后的空余点位', '', '', '', '增加对应盘柜的 IO 模块、减少设备或清理旧表占用', '', ''],
    ];
    errorRows.forEach((row) => addTableRow(section7, row));

    const guideSheet = XLSX.utils.aoa_to_sheet(guideRows);
    guideSheet['!cols'] = [
      { wch: 30 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 25 },
      { wch: 25 },
      { wch: 25 },
    ];

    // 应用说明页样式（A1 扩展到 H 列）
    const titleRow = 0;
    for (let c = 0; c < 8; c++) {
      const cellRef = XLSX.utils.encode_cell({ r: titleRow, c });
      if (guideSheet[cellRef]) {
        guideSheet[cellRef].s = {
          font: { name: 'Microsoft YaHei', bold: true, sz: 16, color: { rgb: 'FFFFFFFF' } },
          fill: { fgColor: { rgb: 'FF1E4D8C' } },
          alignment: { horizontal: 'center' as const, vertical: 'center' as const },
          border: borderStyle,
        };
      }
    }

    // 根据章节实际行号动态生成合并单元格
    const getSectionMergeRanges = (title: string): { c: number; ce: number }[] => {
      if (title.startsWith('一、')) return [{ c: 2, ce: 4 }, { c: 5, ce: 7 }];
      if (title.startsWith('二、')) return [{ c: 2, ce: 7 }];
      if (title.startsWith('三、') || title.startsWith('四、')) return [{ c: 1, ce: 7 }];
      if (title.startsWith('五、')) return [{ c: 5, ce: 6 }];
      if (title.startsWith('六、')) return [{ c: 0, ce: 7 }];
      if (title.startsWith('七、')) return [{ c: 1, ce: 4 }, { c: 5, ce: 7 }];
      return [];
    };

    guideSheet['!merges'] = [
      // 大标题 A:H
      { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
    ];

    sections.forEach((sec) => {
      // 章节标题 A:H
      guideSheet['!merges'].push({ s: { r: sec.titleRow, c: 0 }, e: { r: sec.titleRow, c: 7 } });
      if (sec.dataEnd === null) return;
      const start = sec.headerRow ?? sec.dataStart ?? sec.titleRow + 1;
      const end = sec.dataEnd;
      const ranges = getSectionMergeRanges(sec.title);
      for (let r = start; r <= end; r++) {
        ranges.forEach((range) => {
          guideSheet['!merges'].push({ s: { r, c: range.c }, e: { r, c: range.ce } });
        });
      }
    });

    // 每个标题前一行的分隔行按前一个章节的内容合并格式进行合并
    sections.forEach((sec, idx) => {
      const sepRow = sec.titleRow - 1;
      if (sepRow < 0) return;
      if (idx === 0) {
        guideSheet['!merges'].push({ s: { r: sepRow, c: 0 }, e: { r: sepRow, c: 7 } });
        return;
      }
      const ranges = getSectionMergeRanges(sections[idx - 1].title);
      ranges.forEach((range) => {
        guideSheet['!merges'].push({ s: { r: sepRow, c: range.c }, e: { r: sepRow, c: range.ce } });
      });
    });

    let rowIdx = 2;
    while (rowIdx < guideRows.length) {
      const row = guideRows[rowIdx];
      const firstCell = row[0];

      // 小节标题
      if (firstCell && /^[一二三四五六七]、/.test(firstCell)) {
        for (let c = 0; c < 8; c++) {
          const cellRef = XLSX.utils.encode_cell({ r: rowIdx, c });
          if (guideSheet[cellRef]) guideSheet[cellRef].s = sectionTitleStyle;
        }
        rowIdx++;
        continue;
      }

      // 表格子表头
      if (
        firstCell === '列名' ||
        firstCell === '优先级' ||
        firstCell === '项目' ||
        firstCell === '设备类型 / 别名' ||
        firstCell === '错误类型'
      ) {
        for (let c = 0; c < 8; c++) {
          const cellRef = XLSX.utils.encode_cell({ r: rowIdx, c });
          if (guideSheet[cellRef]) guideSheet[cellRef].s = tableHeaderStyle;
        }
        rowIdx++;
        continue;
      }

      // 普通表格行
      const isWarning = firstCell && /限制|错误|无法|不存在|不一致|溢出|为空/.test(row[0] + row[1]);
      const isNote = firstCell && (/^\d+$/.test(firstCell) || /^\d+、/.test(firstCell));
      const isZebra = rowIdx % 2 === 0;

      for (let c = 0; c < 8; c++) {
        const cellRef = XLSX.utils.encode_cell({ r: rowIdx, c });
        if (!guideSheet[cellRef]) continue;

        if (isWarning) {
          guideSheet[cellRef].s = warningStyle;
        } else if (isNote) {
          guideSheet[cellRef].s = noteStyle;
        } else {
          guideSheet[cellRef].s = {
            ...tableCellStyle,
            fill: isZebra ? { fgColor: { rgb: 'FFF8F9FA' } } : undefined,
          };
        }
      }

      rowIdx++;
    }

    // 说明页自适应行高
    const estimateLines = (text: string, width: number): number => {
      if (!text) return 1;
      const segments = String(text).split('\n');
      return segments.reduce((sum, seg) => {
        return sum + Math.max(1, Math.ceil(seg.length / Math.max(1, width)));
      }, 0);
    };

    const guideColWidths = [28, 10, 10, 10, 10, 25, 25, 25];
    const getMergedWidth = (r: number, c: number): number => {
      const merge = guideSheet['!merges']?.find(
        (m) => m.s.r <= r && r <= m.e.r && m.s.c <= c && c <= m.e.c
      );
      if (merge) {
        return guideColWidths.slice(merge.s.c, merge.e.c + 1).reduce((a, b) => a + b, 0);
      }
      return guideColWidths[c] ?? 10;
    };

    const rawHeights = guideRows.map((row, idx) => {
      if (idx === 0) return { hpt: 32 };
      const firstCell = row[0];
      if (firstCell && /^[一二三四五六七]、/.test(firstCell)) return { hpt: 24 };
      if (
        firstCell === '列名' ||
        firstCell === '优先级' ||
        firstCell === '项目' ||
        firstCell === '设备类型 / 别名' ||
        firstCell === '错误类型'
      ) {
        return { hpt: 22 };
      }
      let maxLines = 1;
      row.forEach((cell, cIdx) => {
        const text = cell ? String(cell) : '';
        if (!text) return;
        maxLines = Math.max(maxLines, estimateLines(text, getMergedWidth(idx, cIdx)));
      });
      return { hpt: Math.max(18, maxLines * 14 + 4) };
    });

    // 第11行分隔行固定行高50；第80行与81行（七、数据区）行高保持一致
    guideSheet['!rows'] = rawHeights.map((h, idx) => (idx === 10 ? { hpt: 50 } : h));
    const section7Info = sections.find((s) => s.title.startsWith('七、'));
    if (section7Info && section7Info.dataEnd !== null) {
      const start = section7Info.dataStart ?? section7Info.headerRow ?? 0;
      const end = section7Info.dataEnd;
      const maxH = Math.max(...rawHeights.slice(start, end + 1).map((h) => h.hpt ?? 18));
      for (let r = start; r <= end; r++) {
        guideSheet['!rows'][r] = { hpt: maxH };
      }
    }

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '设备信息录入');
    XLSX.utils.book_append_sheet(workbook, guideSheet, '填写说明与设备类型参考');

    XLSX.writeFile(workbook, `设备信息导入模板_${new Date().toISOString().split('T')[0]}.xlsx`);
  }
}
