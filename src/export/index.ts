import * as XLSX from 'xlsx-js-style';
import type { PLCConfig, DeviceTypeConfig } from '../types';
import { TableInstructions } from './sheets/TableInstructions';
import { ConfigSheet } from './sheets/ConfigSheet';
import { IOPointStats } from './sheets/IOPointStats';
import { IODetailSheet } from './sheets/IODetailSheet';
import type { SheetConfig, GeneratedSheet } from './interfaces';
import type { DevicePointAllocation } from '../types/import';
import { generateDevicePoints } from './tools/TagNameGenerator';
import type { ExistingSheetData } from './tools/IOSheetParser';
import { findDuplicateCabinetNames, IO_DETAIL_COLUMNS } from './template/WorkbookTemplateContract';

export function generateWorkbook(config: PLCConfig): XLSX.WorkBook {
  return generateWorkbooks([config]);
}

export function generateWorkbooks(configs: PLCConfig[]): XLSX.WorkBook {
  const workbook = XLSX.utils.book_new();

  const tableInstructions = new TableInstructions();
  const { name: instructionsName, sheet: instructionsSheet } = tableInstructions.generate({ appConfig: configs[0], workbook, plcIndex: 0, totalPLCs: configs.length });
  XLSX.utils.book_append_sheet(workbook, instructionsSheet, instructionsName);

  const configSheetGenerator = new ConfigSheet();
  const { name: configName, sheet: configSheet } = configSheetGenerator.generateForAllPLCs(configs);
  XLSX.utils.book_append_sheet(workbook, configSheet, configName);

  const ioPointStatsGenerator = new IOPointStats();
  const { name: statsName, sheet: statsSheet } = ioPointStatsGenerator.generateForAllPLCs(configs);
  XLSX.utils.book_append_sheet(workbook, statsSheet, statsName);

  const ioDetailSheets = IODetailSheet.generateAllCabinetSheetsForAllPLCs(configs);
  ioDetailSheets.forEach(({ name, sheet }) => {
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  });

  return workbook;
}

/**
 * 检查旧 IO 表数据中哪些盘柜已包含 Panel 设备点位。
 * 旧表中的 Panel 点位会通过 restoreExistingData 回写到新模板，
 * 因此无需再次生成，否则会导致重复。
 * 检测依据：Equipment 列（col 16）值为 "Panel" 的行。
 */
function getCabinetsWithExistingPanelData(existingData: ExistingSheetData): Set<string> {
  const result = new Set<string>();
  for (const [cabinetName, rows] of Object.entries(existingData)) {
    const hasPanel = rows.some(row =>
      row.colValues.some(cv => cv.col === IO_DETAIL_COLUMNS.equipment.index && cv.value.toLowerCase() === 'panel')
    );
    if (hasPanel) {
      result.add(cabinetName);
    }
  }
  return result;
}

/**
 * 为每个盘柜自动生成 Panel 设备点位分配
 * Panel 设备点位代表盘柜本身的固有点位，不需要用户导入设备
 * @param skipCabinets 需要跳过的盘柜名集合（旧表已包含 Panel 点位的盘柜）
 */
function generatePanelAllocations(
  config: PLCConfig,
  deviceTypes: DeviceTypeConfig[],
  skipCabinets?: Set<string>,
): DevicePointAllocation[] {
  const panelConfig = deviceTypes.find(dt => dt.name === 'Panel');
  if (!panelConfig) return [];

  const allocations: DevicePointAllocation[] = [];

  config.cabinets.forEach((cabinet) => {
    if (cabinet.isCPUOnly) return;
    if (skipCabinets?.has(cabinet.name)) return;

    const points = generateDevicePoints(cabinet.name, panelConfig);
    const pointCounters = { DI: 0, DO: 0, AI: 0, AO: 0 };

    points.forEach((point) => {
      const startP = pointCounters[point.ioType];
      allocations.push({
        cabinetName: cabinet.name,
        ioType: point.ioType,
        device: {
          id: `panel-${cabinet.name}`,
          name: cabinet.name,
          deviceType: 'Panel',
          cabinetName: cabinet.name,
          TagName: point.tagName,
          comment: point.comment,
          location: cabinet.location || '',
          remark: '',
        },
        startPoint: startP,
        endPoint: startP,
        ioAddresses: [],
      });
      pointCounters[point.ioType]++;
    });
  });

  return allocations;
}

export function generateWorkbookWithDeviceData(
  config: PLCConfig,
  allocations: DevicePointAllocation[],
  deviceTypes?: DeviceTypeConfig[],
  existingData?: ExistingSheetData,
): XLSX.WorkBook {
  return generateWorkbooksWithDeviceData([config], allocations, deviceTypes, existingData);
}

function assertUniqueCabinetSheetNames(configs: PLCConfig[]): void {
  const duplicates = findDuplicateCabinetNames(configs);
  if (duplicates.length > 0) {
    throw new Error(`多个 PLC 中的盘柜名称不能重复：${duplicates.join('、')}`);
  }
}

export function generateWorkbooksWithDeviceData(
  configs: PLCConfig[],
  allocations: DevicePointAllocation[],
  deviceTypes?: DeviceTypeConfig[],
  existingData?: ExistingSheetData,
): XLSX.WorkBook {
  if (configs.length === 0) {
    throw new Error('没有可导出的 PLC 配置');
  }
  assertUniqueCabinetSheetNames(configs);

  const workbook = XLSX.utils.book_new();

  const tableInstructions = new TableInstructions();
  const { name: instructionsName, sheet: instructionsSheet } = tableInstructions.generate({ appConfig: configs[0], workbook, plcIndex: 0, totalPLCs: configs.length });
  XLSX.utils.book_append_sheet(workbook, instructionsSheet, instructionsName);

  const configSheetGenerator = new ConfigSheet();
  const { name: configName, sheet: configSheet } = configSheetGenerator.generateForAllPLCs(configs);
  XLSX.utils.book_append_sheet(workbook, configSheet, configName);

  const ioPointStatsGenerator = new IOPointStats();
  const { name: statsName, sheet: statsSheet } = ioPointStatsGenerator.generateForAllPLCs(configs);
  XLSX.utils.book_append_sheet(workbook, statsSheet, statsName);

  let ioDetailSheets = IODetailSheet.generateAllCabinetSheetsForAllPLCs(configs);

  // 自动为每个盘柜生成 Panel 设备点位（在所有设备点位之前）
  // 当基于旧 IO 表生成时，旧表已包含盘柜自带点位（Panel），这些点位会通过
  // restoreExistingData 回写到新模板中，无需再次生成，否则会重复。
  // 仅对旧表中不存在 Panel 点位的盘柜（如新增盘柜）生成 Panel 点位。
  if (deviceTypes) {
    const skipCabinets = existingData
      ? getCabinetsWithExistingPanelData(existingData)
      : undefined;
    const panelAllocations = configs.flatMap((config) =>
      generatePanelAllocations(config, deviceTypes, skipCabinets)
    );
    allocations = [...panelAllocations, ...allocations];
  }

  // 如果提供了已有 IO 表数据，先把旧数据回写到新生成的空模板中
  // 这样 injectDeviceData 的 isRowOccupied 检查能正确识别已占用行，
  // 新设备才会写入真正的空位而非覆盖旧数据的位置
  if (existingData) {
    ioDetailSheets = IODetailSheet.restoreExistingData(ioDetailSheets, existingData);
  }

  ioDetailSheets = IODetailSheet.injectDeviceData(ioDetailSheets, allocations, deviceTypes);
  
  ioDetailSheets.forEach(({ name, sheet }) => {
    XLSX.utils.book_append_sheet(workbook, sheet, name);
  });

  return workbook;
}

export function exportWorkbook(workbook: XLSX.WorkBook, filename?: string): void {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '');
  const defaultFilename = filename || `IO表_含设备信息_${timestamp}.xlsx`;
  XLSX.writeFile(workbook, defaultFilename);
}

export { TableInstructions } from './sheets/TableInstructions';
export { ConfigSheet } from './sheets/ConfigSheet';
export { IOPointStats } from './sheets/IOPointStats';
export { IODetailSheet } from './sheets/IODetailSheet';
export type { SheetConfig, GeneratedSheet, SheetGenerator } from './interfaces';

export { DeviceInfoImporter } from './tools/DeviceInfoImporter';
export {
  areEquipmentTypesCompatible,
  findEquipmentTypeConflicts,
  formatEquipmentTypeConflict,
  normalizeEquipmentIdForConsistency,
  normalizeEquipmentTypeForConsistency,
} from './tools/EquipmentTypeConsistency';
export { ModuleConfigGenerator } from './tools/ModuleConfigGenerator';
export type { ModuleGenerationPlan, CabinetModulePlan, ModuleTypePlan } from './tools/ModuleConfigGenerator';
export {
  generateStep7CommunicationTable,
  getStep7CategoryLabel,
  getStep7SupportedCategories,
  getStep7TypeOptions,
  loadBuiltInStep7CommunicationTemplates,
  UnknownStep7DeviceTypeError,
} from './tools/Step7CommunicationTable';
export type {
  Step7CommunicationCategory,
  Step7CommunicationOptions,
  Step7CommunicationResult,
  Step7CommunicationTableType,
  Step7CommunicationTemplates,
  UnknownStep7TypeMapping,
} from './tools/Step7CommunicationTable';

export type {
  ImportedDevice,
  ImportValidationResult,
  ImportValidationError,
  OverflowCheckResult,
  CabinetOverflowError,
  DevicePointAllocation,
} from '../types/import';

// 导出旧 IO 表解析相关类型
export type { OccupiedRowMap, IOSheetValidation, ExistingSheetData, ExistingRowData, CabinetEmptyPoints, CabinetPointUsage } from './tools/IOSheetParser';

// 导出地址冲突检测工具
export {
  checkAddressConflict,
  findAllConflicts,
  findAllConflictsWithDetails,
  generateConflictReport,
  getSlotAddressDescription,
  getAddressRanges,
  getSlotAddressInfo,
  calculateEndAddress,
  calculateModuleEndAddress,
  calculateStandardModuleRanges,
  calculateHAModuleRanges,
  findInvalidAddressRanges,
} from './tools/AddressConflictChecker';

// 导出TagName生成器
export {
  generateDevicePoints,
  isGasCabinetDevice,
} from './tools/TagNameGenerator';
export type { GeneratedPoint, CustomDevicePoint } from './tools/TagNameGenerator';
export {
  parseIOTypeColumn,
  parseIOTypeFromAddress,
  validateIOTypeAndAddress,
} from './tools/IOTypeParser';
export type { IOType, IOTypeValidationResult } from './tools/IOTypeParser';
export type {
  AddressStrategy,
  AddressType,
  ZoneType,
  AddressRange,
  SlotAddressInfo,
  ConflictInfo,
  DetailedConflictInfo,
  AddressConflictParams,
  CheckSingleAddressParams,
} from './tools/AddressConflictChecker';
