/**
 * PLC IO表生成系统 - IO详情表解析器
 *
 * ===== 功能说明 =====
 * 解析已有的 IO 详情 Excel 工作表，提取已占用行位图并执行校验检查。
 * 主要用于在设备导入时识别哪些 IO 行已被之前生成的 Excel 占用，
 * 避免覆盖已有数据。
 *
 * ===== 核心流程 =====
 * 1. 读取 Excel 文件，匹配 sheet 名与盘柜名
 * 2. 扫描每个 sheet 中的 IO 数据行，按 IO 类型收集全部 IO 点
 * 3. 使用与 IODetailSheet.injectDeviceData 完全一致的排序逻辑排序
 * 4. 检查 O 列（TagName-SCADA，index 14）是否非空来判断占用
 * 5. 构建占用行位图（OccupiedRowMap），索引 = 排序后数组下标
 * 6. 执行多种校验检查（盘柜匹配、Panel 占用、模块一致性、容量警告等）
 */

import * as XLSX from 'xlsx-js-style';
import { getStationSlotNumbers, isCommunicationModule, type PLCConfig, type SlaveType, type StationProtocol } from '../../types';
import { inferAbStationProtocol, parseManualStationAddress, parseStationProtocol, protocolFromConfigRow } from './StationCommunication';
import { validateIOTypeAndAddress } from './IOTypeParser';
import {
  IO_DETAIL_COLUMNS,
  IO_WORKBOOK_TEMPLATE,
  isIODetailHeaderRow,
  normalizeCabinetName,
  validateIOWorkbookTemplate,
} from '../template/WorkbookTemplateContract';
import { getExcelCellString, hasExcelCellStrikethrough, isExcelCellNonEmpty, restoreImportedStrikethrough } from './ExcelCellUtils';

// ─── 类型导出 ───────────────────────────────────────────────

/**
 * 占用行位图：记录每个盘柜每种IO类型中哪些点位索引已被占用
 * 索引 = IO点在 points[] 排序后的数组下标（与 injectDeviceData 中 startPoint 映射一致）
 */
export interface OccupiedRowMap {
  [cabinetName: string]: {
    DI: Set<number>;
    DO: Set<number>;
    AI: Set<number>;
    AO: Set<number>;
  };
}

/**
 * 旧 IO 表中已占用行的原始单元格数据。
 * key = 盘柜名，value = 该盘柜 sheet 中每个已占用行（O:T任一非空）的设备列数据。
 * 用于在生成新 IO 表时，把旧数据回写到新模板的对应行，使 injectDeviceData 能识别已占用行。
 */
export interface ExistingSheetData {
  [cabinetName: string]: ExistingRowData[];
}

export interface ExistingRowData {
  /** Excel 行号（0-based），仅用于调试，实际写入用 colValues */
  row: number;
  /** IO 地址（J列, col 9），用于排序匹配 */
  ioAddress: string;
  /** IO 类型（L列, col 11） */
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  /** STATION/SLOT（I列, col 8） */
  station: string;
  /** 需要保留的业务/测试单元格，按列号索引；U列公式由新模板生成。 */
  colValues: { col: number; value: string; cell?: XLSX.CellObject }[];
  /** Feature 列（M列, col 12）值，如 NC 标记 */
  feature?: string;
  /** O:R 任一单元格带删除线时，该点位视为已取消。 */
  cancelled: boolean;
}

/**
 * 检测结果
 */
export interface IOSheetValidation {
  valid: boolean;
  warnings: string[];
  errors: string[];
  details: {
    cabinetCount: number;        // 检测到的盘柜数量
    matchedCabinets: string[];  // 与当前配置匹配的盘柜
    unmatchedCabinets: string[];// 未匹配的盘柜（在Excel中但不在当前配置中）
    missingCabinets: string[];  // 缺失的盘柜（在当前配置中但不在Excel中）
    totalOccupiedDI: number;    // 已占用DI点数
    totalOccupiedDO: number;
    totalOccupiedAI: number;
    totalOccupiedAO: number;
  };
}

/**
 * 旧 IO 表自身行数计算出的每个盘柜空点位
 * key = 盘柜名，value = 该盘柜各 IO 类型的空余点位数
 */
export interface CabinetEmptyPoints {
  [cabinetName: string]: {
    DI: number;
    DO: number;
    AI: number;
    AO: number;
  };
}

/**
 * 旧 IO 表每个盘柜各 IO 类型的点位使用明细
 */
export interface CabinetPointUsage {
  [cabinetName: string]: {
    DI: { total: number; occupied: number; empty: number };
    DO: { total: number; occupied: number; empty: number };
    AI: { total: number; occupied: number; empty: number };
    AO: { total: number; occupied: number; empty: number };
  };
}

/**
 * 从 IO点位统计 表中解析出的模块点数
 */
export interface ParsedModuleSizes {
  DI: number;
  DO: number;
  AI: number;
  AO: number;
}

/**
 * 从 Config 表中解析出的槽位信息
 */
export interface ParsedSlot {
  slotNumber: number;
  moduleType: string;
  startAddress: number;
  endAddress: number;
  iStartAddress: number;
  iEndAddress: number;
  newPotentialGroup: boolean;
  imIpAddress?: string;
  imIpUnlocked?: boolean;
  stationNumber?: number;
  communicationRowPresent?: boolean;
}

/**
 * 从 Config 表中解析出的站点信息
 */
export interface ParsedStation {
  name: string;
  slots: ParsedSlot[];
}

/**
 * 从 Config 表中解析出的盘柜信息
 */
export interface ParsedCabinet {
  name: string;
  location: string;
  stations: ParsedStation[];
}

/**
 * 从 Config 表 B1/标题行解析出的 PLC 信息
 */
export interface ParsedPLCInfo {
  plcType: 'siemens' | 'ab';
  plcModel: string;
  slaveType: SlaveType;
  stationProtocol?: StationProtocol;
}

export interface ParsedPLCConfig {
  plcInfo: ParsedPLCInfo;
  cabinets: ParsedCabinet[];
  moduleSizes: ParsedModuleSizes;
}

/**
 * 从旧 IO 表系统 sheet 中解析出的完整模块配置
 */
export interface ParsedConfigFromSheet {
  projectName: string;
  plcs: ParsedPLCConfig[];
  /** 兼容单 PLC 调用：取第一套 PLC。 */
  plcInfo: ParsedPLCInfo;
  /** 兼容旧调用：汇总全部 PLC 的盘柜。 */
  cabinets: ParsedCabinet[];
  /** 兼容单 PLC 调用：取第一套 PLC 的模块点数。 */
  moduleSizes: ParsedModuleSizes;
  warnings?: string[];
}

// ─── 内部辅助类型 ──────────────────────────────────────────

interface IORowData {
  row: number;         // Excel 中行号（0-based）
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  ioAddress: string;   // J 列值（IO地址）
  station: string;     // I 列值（STATION/SLOT），用于排序匹配
  tagName: string;     // O 列值（TagName-SCADA），用于判断是否占用
  equipment: string;   // Q 列值（Equipment），用于 Panel 检测
  occupied: boolean;   // O:T 任一业务单元格非空
}

// ─── 内部辅助函数 ──────────────────────────────────────────

/**
 * 严格非空判断，等价于 Excel 的 LEN(TRIM(INDIRECT(...)))>0
 * 规则：
 * 1. 排除 null / undefined
 * 2. 排除纯空格字符串（trim 后长度为 0）
 * 3. 排除纯数字 0（Excel 中空单元格被 xlsx 解析为 0）
 * 4. 排除空字符串 ''
 * 5. 仅当 trim 后有实际文字内容时判定为非空
 */
/**
 * 获取单元格的字符串值，严格按 LEN(TRIM())>0 判断
 * 返回 trim 后的字符串；空单元格返回 ''
 */
function getCellString(cell: XLSX.CellObject | undefined): string {
  return getExcelCellString(cell);
}

/**
 * 获取单元格的数值，无法解析时返回 null
 */
function getCellNumber(cell: XLSX.CellObject | undefined): number | null {
  if (!cell) return null;
  if (cell.v === null || cell.v === undefined) return null;
  if (typeof cell.v === 'number') {
    if (cell.v === 0) return null;
    return cell.v;
  }
  const str = String(cell.v).trim();
  if (str === '') return null;
  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

/**
 * 获取单元格的数值，无法解析时返回默认值
 */
function getCellNumberWithDefault(cell: XLSX.CellObject | undefined, defaultValue: number): number {
  const num = getCellNumber(cell);
  return num === null ? defaultValue : num;
}

/**
 * 获取单元格的填充颜色（统一为 8 位 ARGB 字符串，如 FF90EE90）
 * xlsx-js-style 写入时带 FF 前缀，但读取时可能省略 FF 前缀，需要统一补全。
 */
function getCellFillColor(cell: XLSX.CellObject | undefined): string | null {
  if (!cell || !cell.s) return null;
  // xlsx-js-style 的 cell.s 本身就是 fill 样式对象（{ patternType, fgColor }）
  const style = cell.s as {
    fill?: { fgColor?: { rgb?: string; theme?: number } };
    fgColor?: { rgb?: string; theme?: number };
    __proto__?: { IndexedColors?: Record<number, { rgb?: string }> };
  };
  const fill = style.fill || style;
  if (!fill || !fill.fgColor) return null;
  if (fill.fgColor.rgb) {
    const rgb = String(fill.fgColor.rgb).toUpperCase().replace(/^#/, '');
    return rgb.length === 6 ? `FF${rgb}` : rgb;
  }
  // 处理 theme / indexed 颜色：尝试通过 indexedColors 映射
  if (fill.fgColor.theme !== undefined && style.__proto__?.IndexedColors) {
    const indexed = style.__proto__.IndexedColors[fill.fgColor.theme];
    if (indexed && indexed.rgb) {
      const rgb = String(indexed.rgb).toUpperCase().replace(/^#/, '');
      return rgb.length === 6 ? `FF${rgb}` : rgb;
    }
  }
  return null;
}

/**
 * 判断单元格填充颜色是否为新电位组标记色
 */
function isNewPotentialGroupColor(cell: XLSX.CellObject | undefined): boolean {
  const color = getCellFillColor(cell);
  return color === 'FF90EE90';
}

/**
 * 从文件名解析项目名称：截取 IO_List（不区分大小写、允许连字符/下划线/空格）前面的字符，
 * 并去除末尾的 '-' 或 '_'。
 */
export function parseProjectNameFromFileName(fileName: string): string {
  const nameWithoutExt = fileName.replace(/\.[^/.]+$/, '');
  const match = nameWithoutExt.match(/(.+?)[\s_-]?IO[\s_-]?LIST/i);
  if (match) {
    let name = match[1].trim();
    if (name.endsWith('-') || name.endsWith('_')) {
      name = name.slice(0, -1);
    }
    return name;
  }
  return nameWithoutExt;
}

/**
 * 将字符串映射为合法的 SlaveType
 */
function parseSlaveType(value: string): SlaveType {
  const normalized = value.toUpperCase().replace(/[\s-]/g, '');
  switch (normalized) {
    case 'ET200SP':
      return 'ET200SP';
    case 'ET200SPHA':
      return 'ET200SP-HA';
    case 'ET200M':
      return 'ET200M';
    case '1756':
      return '1756';
    case '1794':
      return '1794';
    default:
      return 'ET200SP';
  }
}

/**
 * 解析 Config 表 B1/标题行中的 PLC 信息。
 * 格式示例：C05-1F-CMS-PLC01（Siemens+ET200SP）
 */
function parsePLCInfoFromConfigCell(cell: XLSX.CellObject | undefined): ParsedPLCInfo | null {
  const value = getCellString(cell);
  if (!value) return null;

  // 支持全角括号（）或半角括号 ()
  const match = value.match(/^(.*?)[（(]\s*(Siemens|AB)\s*\+\s*([^+）)]+?)(?:\s*\+\s*([^）)]+))?[）)]\s*$/i);
  if (!match) return null;

  const plcModel = match[1].trim();
  const plcType = match[2].toLowerCase() === 'ab' ? 'ab' : 'siemens';
  const slaveTypeStr = match[3].trim();
  const stationProtocol = match[4] ? parseStationProtocol(match[4], plcType) : undefined;
  if (match[4] && !stationProtocol) throw new Error('Config 表 PLC 标题的从站通讯协议无效：' + value);

  return {
    plcModel,
    plcType,
    slaveType: parseSlaveType(slaveTypeStr),
    stationProtocol,
  };
}

// ─── 导出排序函数（可复用） ──────────────────────────────────

/**
 * 按IO地址排序，与 IODetailSheet.injectDeviceData 中逻辑完全一致
 * 支持西门子地址（I0.0、PIW512）和 AB 地址（RO:0:I.Data.6）
 */
export function sortIOPointsByAddress<T extends { ioAddress: string }>(points: T[]): T[] {
  return [...points].sort((a, b) => {
    const addrA = a.ioAddress;
    const addrB = b.ioAddress;
    if (addrA.startsWith('RO:')) {
      const numA = parseInt(addrA.split('.').pop() || '0', 10);
      const numB = parseInt(addrB.split('.').pop() || '0', 10);
      return numA - numB;
    }
    const matchA = addrA.match(/\d+(\.\d+)?/);
    const matchB = addrB.match(/\d+(\.\d+)?/);
    const valA = matchA ? parseFloat(matchA[0]) : 0;
    const valB = matchB ? parseFloat(matchB[0]) : 0;
    return valA - valB;
  });
}

// ─── 核心导出函数 ──────────────────────────────────────────

/**
 * 解析已有 IO 详情 Excel，构建占用行位图
 * @param file 上传的 Excel 文件
 * @param config 当前 PLC 配置（用于匹配盘柜名称和模块参数）
 * @param diModuleSize DI模块大小（用于计算模块号）
 * @returns { occupiedMap, validation, existingData, emptyPoints, pointUsage, allCabinetNames, parsedConfig }
 */
export function parseOccupiedRowsFromSheet(
  file: File,
  config: PLCConfig | PLCConfig[],
  diModuleSize?: number,
): Promise<{ occupiedMap: OccupiedRowMap; validation: IOSheetValidation; existingData: ExistingSheetData; emptyPoints: CabinetEmptyPoints; pointUsage: CabinetPointUsage; allCabinetNames: string[]; parsedConfig: ParsedConfigFromSheet | null }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellStyles: true, bookFiles: true });
        restoreImportedStrikethrough(workbook);
        const templateErrors = validateIOWorkbookTemplate(workbook);
        if (templateErrors.length > 0) {
          throw new Error(`旧 IO 表格式与预定义格式不一致：\n${templateErrors.join('\n')}`);
        }

        const occupiedMap: OccupiedRowMap = {};
        const existingData: ExistingSheetData = {};
        const emptyPoints: CabinetEmptyPoints = {};
        const pointUsage: CabinetPointUsage = {};
        const allCabinetNames: string[] = [];
        const warnings: string[] = [];
        const errors: string[] = [];

        const matchedCabinets: string[] = [];
        const unmatchedCabinets: string[] = [];
        const missingCabinets: string[] = [];

        let totalOccupiedDI = 0;
        let totalOccupiedDO = 0;
        let totalOccupiedAI = 0;
        let totalOccupiedAO = 0;

        const configs = Array.isArray(config) ? config : [config];
        const configCabinetContexts = configs.flatMap((plcConfig) =>
          plcConfig.cabinets.map((cabinet) => ({ plcConfig, cabinet }))
        );
        const configCabinetNames = configCabinetContexts.map(({ cabinet }) => normalizeCabinetName(cabinet.name));

        // 优先从 Config 表和 IO点位统计表读取旧表的模块配置与模块点数
        const parsedConfig = parseConfigFromSheet(workbook, file.name);
        const parsedCabinetMap = new Map<string, ParsedCabinet>();
        if (parsedConfig) {
          const parsedCabinetNames = new Set<string>();
          parsedConfig.cabinets.forEach((cab) => {
            const normalizedName = normalizeCabinetName(cab.name);
            if (!normalizedName || parsedCabinetNames.has(normalizedName)) {
              throw new Error(`旧 IO 表格式与预定义格式不一致：\nConfig 中存在重复或为空的盘柜名称“${cab.name}”`);
            }
            parsedCabinetNames.add(normalizedName);
            parsedCabinetMap.set(normalizedName, cab);
          });
          if (parsedConfig.warnings) {
            warnings.push(...parsedConfig.warnings);
          }
        }

        // 系统自动生成的固定 sheet（非盘柜数据），跳过不作为未匹配项
        const fixedSheetNames = IO_WORKBOOK_TEMPLATE.fixedSheets.map((name) => name.toLocaleLowerCase());

        // 遍历所有 sheet，匹配盘柜名
        for (const sheetName of workbook.SheetNames) {
          // 跳过固定 sheet（表格说明、Config、IO点位统计），这些是系统生成的非盘柜 sheet
          if (fixedSheetNames.includes(sheetName.toLocaleLowerCase())) continue;

          const normalizedSheetName = normalizeCabinetName(sheetName.replace(/_io$/i, ''));
          const matchIdx = configCabinetNames.findIndex((cn) => cn === normalizedSheetName);

          const sheet = workbook.Sheets[sheetName];
          if (!sheet || !sheet['!ref']) continue;

          const isMatched = matchIdx !== -1;
          const matchedContext = isMatched ? configCabinetContexts[matchIdx] : undefined;
          const cabinetName = matchedContext?.cabinet.name || sheetName.replace(/_io$/i, '').trim();

          if (isMatched) {
            matchedCabinets.push(cabinetName);
          } else {
            unmatchedCabinets.push(sheetName);
          }
          allCabinetNames.push(cabinetName);

          // 解析该 sheet 的 IO 数据行
          const { rows: ioRows, errors: ioTypeErrors } = extractIORows(sheet, sheetName);
          if (ioTypeErrors.length > 0) {
            throw new Error(`L列 IO Type 与J列 IO Address 校验失败，请修改后重新导入：\n${ioTypeErrors.join('\n')}`);
          }

          // 按类型分组
          const ioPointsByType: Record<string, IORowData[]> = {
            DI: [],
            DO: [],
            AI: [],
            AO: [],
          };
          for (const row of ioRows) {
            ioPointsByType[row.ioType].push(row);
          }

          // 初始化该盘柜的占用位图、已有数据和空点位统计
          occupiedMap[cabinetName] = {
            DI: new Set(),
            DO: new Set(),
            AI: new Set(),
            AO: new Set(),
          };
          existingData[cabinetName] = [];
          emptyPoints[cabinetName] = { DI: 0, DO: 0, AI: 0, AO: 0 };
          pointUsage[cabinetName] = {
            DI: { total: 0, occupied: 0, empty: 0 },
            DO: { total: 0, occupied: 0, empty: 0 },
            AI: { total: 0, occupied: 0, empty: 0 },
            AO: { total: 0, occupied: 0, empty: 0 },
          };

          // 对每种 IO 类型排序并标记占用
          const ioTypes: ('DI' | 'DO' | 'AI' | 'AO')[] = ['DI', 'DO', 'AI', 'AO'];

          // 当前配置下该盘柜的模块大小（用于与旧表结构做交叉校验）
          const cabinetConfig = matchedContext?.cabinet;
          const cabinetPLCConfig = matchedContext?.plcConfig;
          const moduleSizes = {
            DI: cabinetPLCConfig?.diModuleSize ?? configs[0].diModuleSize,
            DO: cabinetPLCConfig?.doModuleSize ?? configs[0].doModuleSize,
            AI: cabinetPLCConfig?.aiModuleSize ?? configs[0].aiModuleSize,
            AO: cabinetPLCConfig?.aoModuleSize ?? configs[0].aoModuleSize,
          };
          for (const ioType of ioTypes) {
            const points = sortIOPointsForAllocation(ioPointsByType[ioType]);

            let occupiedCount = 0;
            points.forEach((point, index) => {
              if (point.occupied) {
                occupiedMap[cabinetName][ioType].add(index);
                occupiedCount++;

                // 收集该已占用行的 O-T 列（col 14-19）和 Feature 列（col 12）数据
                const colValues: { col: number; value: string; cell?: XLSX.CellObject }[] = [];
                for (let col: number = IO_DETAIL_COLUMNS.tagName.index; col <= IO_DETAIL_COLUMNS.interlockTestRemark.index; col++) {
                  if (col === IO_DETAIL_COLUMNS.tagNameLength.index) continue;
                  const cellRef = XLSX.utils.encode_cell({ r: point.row, c: col });
                  const cell = sheet[cellRef];
                  const val = getCellString(cell);
                  // 即使单元格为空，也要保留原有填充色、字体色和删除线等样式。
                  if (cell && (val || cell.f || cell.s)) {
                    colValues.push({ col, value: val, cell: { ...cell } });
                  }
                }
                const featureCell = sheet[XLSX.utils.encode_cell({ r: point.row, c: IO_DETAIL_COLUMNS.feature.index })];
                const feature = getCellString(featureCell) || undefined;
                const cancelled = Array.from(
                  { length: IO_DETAIL_COLUMNS.equipmentId.index - IO_DETAIL_COLUMNS.tagName.index + 1 },
                  (_, offset) => sheet[XLSX.utils.encode_cell({
                    r: point.row,
                    c: IO_DETAIL_COLUMNS.tagName.index + offset,
                  })],
                ).some(hasExcelCellStrikethrough);

                existingData[cabinetName].push({
                  row: point.row,
                  ioAddress: point.ioAddress,
                  ioType: point.ioType,
                  station: point.station,
                  colValues,
                  feature,
                  cancelled,
                });
              }
            });

            if (ioType === 'DI') totalOccupiedDI += occupiedCount;
            else if (ioType === 'DO') totalOccupiedDO += occupiedCount;
            else if (ioType === 'AI') totalOccupiedAI += occupiedCount;
            else if (ioType === 'AO') totalOccupiedAO += occupiedCount;

            // 计算总点位：优先以 Config 表中的模块配置为准，否则使用旧表自身行数
            let totalRowsInOldSheet = points.length;
            const parsedCabinet = isMatched ? parsedCabinetMap.get(normalizeCabinetName(cabinetName)) : undefined;
            if (parsedCabinet && parsedConfig) {
              const moduleCount = parsedCabinet.stations.reduce(
                (sum, station) => sum + station.slots.filter((s) => s.moduleType === ioType).length,
                0,
              );
              const parsedPLC = parsedConfig.plcs.find((plc) =>
                plc.cabinets.some((cabinet) => normalizeCabinetName(cabinet.name) === normalizeCabinetName(cabinetName))
              );
              const parsedModuleSize = (parsedPLC?.moduleSizes ?? parsedConfig.moduleSizes)[ioType];
              totalRowsInOldSheet = moduleCount * parsedModuleSize;
            }

            const emptyCount = Math.max(0, totalRowsInOldSheet - occupiedCount);
            emptyPoints[cabinetName][ioType] = emptyCount;
            pointUsage[cabinetName][ioType] = {
              total: totalRowsInOldSheet,
              occupied: occupiedCount,
              empty: emptyCount,
            };

            // 与当前配置做交叉校验：旧表总点位应等于当前配置总容量
            if (cabinetConfig) {
              const totalAvailableFromConfig = calculateTotalPoints(cabinetConfig, ioType, moduleSizes[ioType]);
              if (totalAvailableFromConfig > 0 && totalRowsInOldSheet !== totalAvailableFromConfig) {
                warnings.push(
                  `盘柜 "${cabinetName}"：旧表 ${ioType} 总点位 (${totalRowsInOldSheet}) 与当前配置 (${totalAvailableFromConfig}) 不一致；生成初始模块配置后请检查`,
                );
              }
            }
          }

          // ─── Panel 设备行校验 ───
          const panelRows = ioRows.filter((r) => r.equipment && r.equipment.toLowerCase() === 'panel');
          const panelOccupied = panelRows.filter((r) => r.occupied);
          if (panelRows.length > 0 && panelOccupied.length !== panelRows.length) {
            warnings.push(
              `盘柜 "${cabinetName}"：Panel 设备行中有 ${panelRows.length - panelOccupied.length} 个未占用的点位`,
            );
          }

          // ─── 模块一致性校验 ───
          const effectiveDiModuleSize = diModuleSize ?? cabinetPLCConfig?.diModuleSize ?? configs[0].diModuleSize;
          const diPoints = ioPointsByType['DI'];
          if (effectiveDiModuleSize > 0 && diPoints.length > 0) {
            if (diPoints.length % effectiveDiModuleSize !== 0) {
              warnings.push(
                `盘柜 "${cabinetName}"：DI 总点数 ${diPoints.length} 不是模块大小 ${effectiveDiModuleSize} 的整数倍`,
              );
            }
          }

          // ─── 容量警告 ───
          if (cabinetConfig) {
            for (const type of ioTypes) {
              const totalAvailable = calculateTotalPoints(cabinetConfig, type, moduleSizes[type]);
              const occupied = occupiedMap[cabinetName][type].size;
              if (totalAvailable > 0 && occupied > totalAvailable) {
                warnings.push(
                  `盘柜 "${cabinetName}"：已占用 ${type} 点数 (${occupied}) 超过模块容量 (${totalAvailable})`,
                );
              }
            }
          }
        }

        // 补充 Config 表中有但盘柜 sheet 中未出现的盘柜（occupied=0）
        if (parsedConfig) {
          const ioTypes: ('DI' | 'DO' | 'AI' | 'AO')[] = ['DI', 'DO', 'AI', 'AO'];
          for (const parsedCab of parsedConfig.cabinets) {
            if (!pointUsage[parsedCab.name]) {
              pointUsage[parsedCab.name] = {
                DI: { total: 0, occupied: 0, empty: 0 },
                DO: { total: 0, occupied: 0, empty: 0 },
                AI: { total: 0, occupied: 0, empty: 0 },
                AO: { total: 0, occupied: 0, empty: 0 },
              };
              emptyPoints[parsedCab.name] = { DI: 0, DO: 0, AI: 0, AO: 0 };
              allCabinetNames.push(parsedCab.name);
            }
            for (const ioType of ioTypes) {
              const moduleCount = parsedCab.stations.reduce(
                (sum, station) => sum + station.slots.filter((s) => s.moduleType === ioType).length,
                0,
              );
              const parsedPLC = parsedConfig.plcs.find((plc) =>
                plc.cabinets.some((cabinet) => normalizeCabinetName(cabinet.name) === normalizeCabinetName(parsedCab.name))
              );
              const moduleSize = (parsedPLC?.moduleSizes ?? parsedConfig.moduleSizes)[ioType];
              const total = moduleCount * moduleSize;
              const occupied = pointUsage[parsedCab.name][ioType].occupied;
              pointUsage[parsedCab.name][ioType] = {
                total,
                occupied,
                empty: Math.max(0, total - occupied),
              };
              emptyPoints[parsedCab.name][ioType] = Math.max(0, total - occupied);
            }
          }
        }

        // 检查缺失的盘柜（配置中有但 Excel 中没有）
        for (const { cabinet } of configCabinetContexts) {
          if (!matchedCabinets.includes(cabinet.name)) {
            missingCabinets.push(cabinet.name);
          }
        }

        const valid = errors.length === 0;

        if (missingCabinets.length > 0) {
          warnings.push(`以下盘柜在 Excel 中未找到: ${missingCabinets.join(', ')}`);
        }
        if (unmatchedCabinets.length > 0) {
          warnings.push(`以下 Excel sheet 未匹配当前配置中的盘柜: ${unmatchedCabinets.join(', ')}`);
        }

        const validation: IOSheetValidation = {
          valid,
          warnings,
          errors,
          details: {
            cabinetCount: matchedCabinets.length,
            matchedCabinets,
            unmatchedCabinets,
            missingCabinets,
            totalOccupiedDI,
            totalOccupiedDO,
            totalOccupiedAI,
            totalOccupiedAO,
          },
        };

        resolve({ occupiedMap, validation, existingData, emptyPoints, pointUsage, allCabinetNames, parsedConfig });
      } catch (err) {
        reject(err);
      }
    };

    reader.onerror = () => {
      reject(new Error('读取 Excel 文件失败'));
    };

    reader.readAsArrayBuffer(file);
  });
}

// ─── 内部辅助函数 ──────────────────────────────────────────

/**
 * 从单个 sheet 中提取所有 IO 数据行
 * 查找 header 行（前 20 行内搜索 "IO Type" 或 "TYPE" 列标识）
 * 然后读取 header 下方的数据行
 */
function extractIORows(sheet: XLSX.WorkSheet, sheetName: string): { rows: IORowData[]; errors: string[] } {
  const rows: IORowData[] = [];
  const errors: string[] = [];
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');

  // 搜索 header 行：在 L 列（index 11）查找 "TYPE" 或 "类型"
  let headerRow = -1;
  const maxSearchRows = Math.min(range.e.r + 1, 20);

  for (let r = range.s.r; r < maxSearchRows; r++) {
    const cellAddr = XLSX.utils.encode_cell({ r, c: IO_DETAIL_COLUMNS.ioType.index });
    const value = getCellString(sheet[cellAddr]).toUpperCase();
    if (value === 'TYPE' || value === 'IO TYPE' || value === '类型') {
      headerRow = r;
      break;
    }
  }

  if (headerRow === -1) {
    // 如果找不到 header，尝试用第一行（跳过 title 行）
    // title 行通常在 r=0，header 可能在 r=1 或 r=2
    for (let r = 1; r <= Math.min(range.e.r, 3); r++) {
      if (getCellString(sheet[XLSX.utils.encode_cell({ r, c: 0 })]) === 'ID') {
        headerRow = r;
        break;
      }
    }
  }

  if (headerRow === -1) {
    return { rows, errors };
  }

  // 确定列索引
  // I 列 (index 8) = STATION/SLOT
  // J 列 (index 9) = IO 地址
  // L 列 (index 11) = IO Type
  // O 列 (index 14) = TagName-SCADA
  // Q 列 (index 16) = Equipment
  const colStation = IO_DETAIL_COLUMNS.stationSlot.index;
  const colIOAddress = IO_DETAIL_COLUMNS.ioAddress.index;
  const colIOType = IO_DETAIL_COLUMNS.ioType.index;
  const colTagName = IO_DETAIL_COLUMNS.tagName.index;
  const colEquipment = IO_DETAIL_COLUMNS.equipment.index;

  // 扫描 header 下方所有数据行
  for (let r = headerRow + 1; r <= range.e.r; r++) {
    if (isIODetailHeaderRow(sheet, r)) continue;
    const typeCell = sheet[XLSX.utils.encode_cell({ r, c: colIOType })];
    const addrCell = sheet[XLSX.utils.encode_cell({ r, c: colIOAddress })];
    const tagCell = sheet[XLSX.utils.encode_cell({ r, c: colTagName })];
    const equipCell = sheet[XLSX.utils.encode_cell({ r, c: colEquipment })];
    const stationCell = sheet[XLSX.utils.encode_cell({ r, c: colStation })];
    const occupied = Array.from(
      { length: IO_DETAIL_COLUMNS.remark.index - IO_DETAIL_COLUMNS.tagName.index + 1 },
      (_, offset) => sheet[XLSX.utils.encode_cell({ r, c: IO_DETAIL_COLUMNS.tagName.index + offset })],
    ).some(isExcelCellNonEmpty);

    const typeValue = getCellString(typeCell);
    const addrValue = getCellString(addrCell);

    // 完全空白的模板行不属于 IO 数据行。
    if (!typeValue && !addrValue) {
      continue;
    }

    const ioTypeResult = validateIOTypeAndAddress(typeValue, addrValue);
    if (!ioTypeResult.valid || !ioTypeResult.ioType) {
      errors.push(`${sheetName} 第 ${r + 1} 行：${ioTypeResult.error}`);
      continue;
    }

    rows.push({
      row: r,
      ioType: ioTypeResult.ioType,
      ioAddress: addrValue,
      station: getCellString(stationCell),
      tagName: isExcelCellNonEmpty(tagCell) ? getCellString(tagCell) : '',
      equipment: getCellString(equipCell),
      occupied,
    });
  }

  return { rows, errors };
}

/** Keep slot appearance order and row order identical across parsing and writing. */
export function sortIOPointsForAllocation<T extends { station: string }>(points: T[]): T[] {
  const stationOrder: string[] = [];
  const pointsByStation = new Map<string, T[]>();
  points.forEach((point) => {
    if (!pointsByStation.has(point.station)) {
      stationOrder.push(point.station);
      pointsByStation.set(point.station, []);
    }
    pointsByStation.get(point.station)!.push(point);
  });
  return stationOrder.flatMap((station) => pointsByStation.get(station) || []);
}

/**
 * 计算盘柜某种 IO 类型的总点数（基于模块配置）
 */
function calculateTotalPoints(
  cabinet: PLCConfig['cabinets'][number],
  ioType: 'DI' | 'DO' | 'AI' | 'AO',
  moduleSize: number,
): number {
  let total = 0;
  for (const station of cabinet.stations) {
    for (const slot of station.slots) {
      if (slot.moduleType === ioType) {
        total += moduleSize;
      }
    }
  }
  return total;
}

// ─── 从 Config / IO点位统计 读取模块信息 ───────────────────────────

/**
 * 解析 IO点位统计 表，读取各 IO 类型的模块点数。
 * S 列为标签文本，T 列为对应数值；默认读取 S3:T6 区域。
 * 兼容旧版 sheet 名 "点位统计" 与新版 "IO点位统计"。
 */
export function parseModuleSizesFromStats(workbook: XLSX.WorkBook): ParsedModuleSizes | null {
  return parseModuleSizesForAllPLCsFromStats(workbook)[0] || null;
}

export function parseModuleSizesForAllPLCsFromStats(workbook: XLSX.WorkBook): ParsedModuleSizes[] {
  const statsSheet = workbook.Sheets['IO点位统计'] || workbook.Sheets['点位统计'];
  if (!statsSheet || !statsSheet['!ref']) return [];

  const range = XLSX.utils.decode_range(statsSheet['!ref']);
  const results: ParsedModuleSizes[] = [];

  // 在 S 列（index 18）搜索 "XX模块点数" 关键字，T 列（index 19）读取数值
  for (let r = range.s.r; r <= range.e.r; r++) {
    const label = getCellString(statsSheet[XLSX.utils.encode_cell({ r, c: 18 })]);
    const valueCell = statsSheet[XLSX.utils.encode_cell({ r, c: 19 })];
    if (label.includes('DI模块点数')) {
      const sizes: Partial<ParsedModuleSizes> = {};
      sizes.DI = getCellNumberWithDefault(valueCell, 32);
      sizes.DO = getCellNumberWithDefault(
        statsSheet[XLSX.utils.encode_cell({ r: r + 1, c: 19 })],
        32,
      );
      sizes.AI = getCellNumberWithDefault(
        statsSheet[XLSX.utils.encode_cell({ r: r + 2, c: 19 })],
        16,
      );
      sizes.AO = getCellNumberWithDefault(
        statsSheet[XLSX.utils.encode_cell({ r: r + 3, c: 19 })],
        16,
      );
      results.push(sizes as ParsedModuleSizes);
    }
  }

  if (results.length > 0) return results;

  return [{
    DI: getCellNumberWithDefault(statsSheet[XLSX.utils.encode_cell({ r: 2, c: 19 })], 32),
    DO: getCellNumberWithDefault(statsSheet[XLSX.utils.encode_cell({ r: 3, c: 19 })], 32),
    AI: getCellNumberWithDefault(statsSheet[XLSX.utils.encode_cell({ r: 4, c: 19 })], 16),
    AO: getCellNumberWithDefault(statsSheet[XLSX.utils.encode_cell({ r: 5, c: 19 })], 16),
  }];
}

// ─── 地址解析辅助类型与函数 ──────────────────────────────────

interface DualAddress {
  q?: number;
  i?: number;
  single?: number;
}

/**
 * 解析地址单元格字符串，支持以下格式：
 * - 纯数字："0"、"4"、"512"
 * - 西门子字节位格式："I0.0"、"Q4.0"、"PIW512"
 * - ET200SP HA 双地址："0/4000"（Q区/I区）
 * - AB 无地址："--" 或空字符串
 */
function parseDualAddress(str: string): DualAddress | null {
  if (!str || str === '--') return null;
  const parts = str.split('/').map((s) => s.trim());
  if (parts.length >= 2) {
    const qMatch = parts[0].match(/\d+(\.\d+)?/);
    const iMatch = parts[1].match(/\d+(\.\d+)?/);
    return {
      q: qMatch ? parseFloat(qMatch[0]) : undefined,
      i: iMatch ? parseFloat(iMatch[0]) : undefined,
    };
  }
  const match = str.match(/\d+(\.\d+)?/);
  return match ? { single: parseFloat(match[0]) } : null;
}

function getAddressValue(addr: DualAddress | null, preferQ: boolean): number {
  if (!addr) return 0;
  if (addr.single !== undefined) return addr.single;
  if (preferQ && addr.q !== undefined) return addr.q;
  if (addr.i !== undefined) return addr.i;
  if (addr.q !== undefined) return addr.q;
  return 0;
}

/**
 * 根据模块类型、起始地址和模块大小计算主地址区结束地址。
 * 标准策略：DI/DO 使用字节地址，AI/AO 使用字地址。
 */
function calculateExpectedEndAddress(
  moduleType: 'DI' | 'DO' | 'AI' | 'AO',
  startAddress: number,
  moduleSize: number,
  isHA = false,
): number {
  if (moduleType === 'DI' || moduleType === 'DO') {
    return startAddress + (moduleSize / 8) * (isHA && moduleType === 'DI' ? 2 : 1) - 1;
  }
  if (isHA && moduleType === 'AI') {
    return startAddress + moduleSize * 2 + moduleSize / 8 - 1;
  }
  return startAddress + moduleSize * 2 - 1;
}

const CONFIG_IO_TYPES: ('DI' | 'DO' | 'AI' | 'AO')[] = ['DI', 'DO', 'AI', 'AO'];

/**
 * 解析 Config 表，读取盘柜、站点、槽位、模块类型、地址信息。
 * 兼容单 PLC 和多 PLC 布局：按 "位置行 + 站点行×5 + 分隔行" 解析每个盘柜。
 * 站点行第一行必须包含 Station#N，start address 行的填充颜色用于识别新电位组。
 * 返回中包含 addressWarnings，记录结束地址校验异常。
 */
export function parseConfigSheet(
  workbook: XLSX.WorkBook,
  moduleSizes: ParsedModuleSizes | ParsedModuleSizes[],
): {
  cabinets: ParsedCabinet[];
  plcInfo: ParsedPLCInfo | null;
  plcs: Array<{ plcInfo: ParsedPLCInfo | null; cabinets: ParsedCabinet[]; moduleSizes: ParsedModuleSizes }>;
  warnings: string[];
} {
  const configSheet = workbook.Sheets['Config'];
  if (!configSheet || !configSheet['!ref']) return { cabinets: [], plcInfo: null, plcs: [], warnings: [] };

  const range = XLSX.utils.decode_range(configSheet['!ref']);
  const cabinets: ParsedCabinet[] = [];
  const parsedPLCs: Array<{ plcInfo: ParsedPLCInfo | null; cabinets: ParsedCabinet[]; moduleSizes: ParsedModuleSizes }> = [];
  const warnings: string[] = [];
  const moduleSizesByPLC = Array.isArray(moduleSizes) ? moduleSizes : [moduleSizes];

  // 收集所有 PLC 标题行位置（A 列为 "NAME"）
  const plcTitleRows: number[] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const cellA = getCellString(configSheet[XLSX.utils.encode_cell({ r, c: 0 })]).toUpperCase();
    if (cellA === 'NAME') {
      plcTitleRows.push(r);
    }
  }

  // 如果没有找到标题，可能是单 PLC 但首行没有 NAME，尝试从首行开始解析
  if (plcTitleRows.length === 0) {
    plcTitleRows.push(range.s.r);
  }

  const { rowLabel, firstModule } = IO_WORKBOOK_TEMPLATE.configColumns;
  for (let plcIdx = 0; plcIdx < plcTitleRows.length; plcIdx++) {
    const startRow = plcTitleRows[plcIdx];
    const endRow = plcIdx < plcTitleRows.length - 1 ? plcTitleRows[plcIdx + 1] - 1 : range.e.r;
    const currentPLCInfo = parsePLCInfoFromConfigCell(
      configSheet[XLSX.utils.encode_cell({ r: startRow, c: rowLabel.index })],
    );
    const currentModuleSizes = moduleSizesByPLC[plcIdx] || moduleSizesByPLC[0];
    const isHA = currentPLCInfo?.slaveType === 'ET200SP-HA';
    const plcCabinets: ParsedCabinet[] = [];
    let protocol = currentPLCInfo?.stationProtocol;

    // 跳过 title 行
    let r = startRow + 1;

    while (r <= endRow) {
      // 盘柜名在 A 列
      const cabinetName = getCellString(configSheet[XLSX.utils.encode_cell({ r, c: 0 })]);
      if (!cabinetName) {
        r++;
        continue;
      }

      // B 列是位置
      const locationCell = getCellString(configSheet[XLSX.utils.encode_cell({ r, c: 1 })]);
      const locationMatch = locationCell.match(/位置[：:]\s*(.+)/);
      const location = locationMatch ? locationMatch[1].trim() : locationCell || '电气间';

      const cabinet: ParsedCabinet = {
        name: cabinetName,
        location,
        stations: [],
      };

      r++;

      // 解析该盘柜下的站点（每个站点 6 行：Station# + Slot NO. + start address + Module Type + end address + 空行）
      while (r <= endRow) {
        const cellB = getCellString(configSheet[XLSX.utils.encode_cell({ r, c: rowLabel.index })]);
        if (!cellB || !cellB.toUpperCase().startsWith('STATION#')) {
          // 可能是下一个盘柜或空行
          break;
        }

        // 解析 Station# 后面的编号
        const stationMatch = cellB.match(/Station#(\d+)/i);
        const stationNumber = stationMatch ? parseInt(stationMatch[1], 10) : cabinet.stations.length + 1;
        const stationName = `Station#${stationNumber}`;
        const station: ParsedStation = { name: stationName, slots: [] };

        // 站点行固定 5 行数据 + 1 行分隔
        const slotNoRow = r + 1;
        const startAddrRow = r + 2;
        const moduleTypeRow = r + 3;
        const endAddrRow = r + 4;
        const communicationRow = r + 5;
        const communicationLabel = communicationRow <= endRow
          ? getCellString(configSheet[XLSX.utils.encode_cell({ r: communicationRow, c: rowLabel.index })]) : '';
        const rowProtocol = protocolFromConfigRow(communicationLabel, currentPLCInfo?.plcType ?? 'siemens');
        if (rowProtocol && protocol && protocol !== rowProtocol) {
          throw new Error('Config 表第 ' + (communicationRow + 1) + ' 行的通讯地址标题与 PLC 通讯协议不一致：' + communicationLabel);
        }
        if (rowProtocol) protocol = rowProtocol;

        if (slotNoRow > endRow || moduleTypeRow > endRow) {
          r += 6;
          break;
        }

        // 从 C 列（index 2）开始读取槽位，直到空单元格
        let col = firstModule.index;
        while (col <= range.e.c) {
          const slotNoCell = configSheet[XLSX.utils.encode_cell({ r: slotNoRow, c: col })];
          const moduleTypeCell = configSheet[XLSX.utils.encode_cell({ r: moduleTypeRow, c: col })];
          const startAddrCell = configSheet[XLSX.utils.encode_cell({ r: startAddrRow, c: col })];
          const endAddrCell = configSheet[XLSX.utils.encode_cell({ r: endAddrRow, c: col })];

          const slotNo = getCellString(slotNoCell);
          const moduleType = getCellString(moduleTypeCell);

          // 如果 Slot NO. 和 Module Type 都为空，认为该站点槽位结束
          if (!slotNo && !moduleType) {
            break;
          }

          if (moduleType && moduleType !== '--') {
            // 解析模块类型：可能是 "DI-01"、"DO-02"、"IM"、"1756-EN2TR" 等
            let baseModuleType = isCommunicationModule(moduleType.toUpperCase()) ? moduleType.toUpperCase() : moduleType;
            if (/^(DI|DO|AI|AO)-\d+$/i.test(moduleType)) {
              baseModuleType = moduleType.split('-')[0].toUpperCase();
            }

            const startAddrStr = getCellString(startAddrCell);
            const endAddrStr = getCellString(endAddrCell);

            const startAddrParsed = parseDualAddress(startAddrStr);
            const endAddrParsed = parseDualAddress(endAddrStr);

            // DI/AI 使用 I 区；HA DO/AO 的 start/end 行均为 Q区/I区 双地址。
            const preferQ = baseModuleType === 'DO' || baseModuleType === 'AO';
            const isDualZoneModule = isHA && (baseModuleType === 'DO' || baseModuleType === 'AO');
            const startAddress = getAddressValue(startAddrParsed, preferQ);
            const endAddress = isDualZoneModule
              ? getAddressValue(endAddrParsed, true)
              : getAddressValue(endAddrParsed, preferQ);
            const iStartAddress = isDualZoneModule ? (startAddrParsed?.i ?? 0) : 0;
            const iEndAddress = isDualZoneModule ? (endAddrParsed?.i ?? 0) : 0;

            // 新电位组：读取 start address 单元格的填充颜色是否为绿色标记色
            const newPotentialGroup = isNewPotentialGroupColor(startAddrCell);

            // 结束地址校验（仅 Siemens 有地址时）
            if (currentPLCInfo?.plcType !== 'ab' && startAddrParsed && currentModuleSizes) {
              const moduleSize = currentModuleSizes[baseModuleType as keyof ParsedModuleSizes] || 0;
              if (moduleSize > 0 && CONFIG_IO_TYPES.includes(baseModuleType as 'DI' | 'DO' | 'AI' | 'AO')) {
                const expectedEnd = calculateExpectedEndAddress(
                  baseModuleType as 'DI' | 'DO' | 'AI' | 'AO',
                  startAddress,
                  moduleSize,
                  isHA,
                );
                const readEnd = getAddressValue(endAddrParsed, preferQ);
                if (readEnd > 0 && Math.abs(readEnd - expectedEnd) > 0.001) {
                  warnings.push(
                    `盘柜 "${cabinetName}" ${stationName} 槽位 ${slotNo} 的 ${baseModuleType} 模块结束地址 ${readEnd} 与根据起始地址 ${startAddress} 计算得到的 ${expectedEnd} 不一致`,
                  );
                }

                // HA DO/AO 额外校验 I 区结束/起始
                if (isDualZoneModule && endAddrParsed) {
                  const readIValue = endAddrParsed.i;
                  if (readIValue !== undefined) {
                    if (baseModuleType === 'DO') {
                      const expectedIEnd = calculateExpectedEndAddress('DO', iStartAddress, moduleSize);
                      if (Math.abs(readIValue - expectedIEnd) > 0.001) {
                        warnings.push(
                          `盘柜 "${cabinetName}" ${stationName} 槽位 ${slotNo} 的 DO 模块 I 区结束地址 ${readIValue} 与根据 I 区起始 ${iStartAddress} 计算得到的 ${expectedIEnd} 不一致`,
                        );
                      }
                    } else if (baseModuleType === 'AO') {
                      const expectedIEnd = iStartAddress + Math.ceil(moduleSize / 8) - 1;
                      if (Math.abs(readIValue - expectedIEnd) > 0.001) {
                        warnings.push(
                          `盘柜 "${cabinetName}" ${stationName} 槽位 ${slotNo} 的 AO 模块 I 区结束地址 ${readIValue} 与根据 I 区起始 ${iStartAddress} 计算得到的 ${expectedIEnd} 不一致`,
                        );
                      }
                    }
                  }
                }
              }
            }

            const slot: ParsedSlot = {
              slotNumber: slotNo ? parseInt(slotNo, 10) : station.slots.length + 1,
              moduleType: baseModuleType,
              startAddress,
              endAddress,
              iStartAddress,
              iEndAddress,
              newPotentialGroup,
            };
            if (rowProtocol && isCommunicationModule(baseModuleType)) {
              slot.communicationRowPresent = true;
              const cell = XLSX.utils.encode_cell({ r: communicationRow, c: col });
              // A numeric 0 is a valid PROFIBUS address. The general IO occupancy rule treats it as empty.
              const raw = configSheet[cell]?.v === 0 ? '0' : getCellString(configSheet[cell]);
              try {
                const communicationAddress = raw === '--' ? undefined : parseManualStationAddress(rowProtocol, raw);
                if (typeof communicationAddress === 'number') slot.stationNumber = communicationAddress;
                if (typeof communicationAddress === 'string') slot.imIpAddress = communicationAddress;
                if (rowProtocol === 'profinet') slot.imIpUnlocked = true;
              } catch (error) {
                throw new Error('Config 表 ' + cell + '（' + cabinetName + ' / ' + stationName + '）' + (error instanceof Error ? error.message : String(error)));
              }
            }
            station.slots.push(slot);
          }

          col++;
        }

        if (station.slots.length > 0) {
          const physicalSlotNumbers = getStationSlotNumbers(
            station.slots.map((slot) => slot.moduleType),
            currentPLCInfo?.slaveType === 'ET200SP-HA',
          );
          station.slots = station.slots.map((slot, index) => ({
            ...slot,
            slotNumber: physicalSlotNumbers[index],
          }));
          cabinet.stations.push(station);
        }

        r += 6;
      }

      if (cabinet.stations.length > 0) {
        cabinets.push(cabinet);
        plcCabinets.push(cabinet);
      }
    }

    if (currentPLCInfo) {
      currentPLCInfo.stationProtocol = protocol ?? (currentPLCInfo.plcType === 'siemens' ? 'profinet'
        : inferAbStationProtocol(plcCabinets.flatMap((cabinet) => cabinet.stations.flatMap((station) => station.slots))));
    }
    parsedPLCs.push({ plcInfo: currentPLCInfo, cabinets: plcCabinets, moduleSizes: currentModuleSizes });
  }

  return { cabinets, plcInfo: parsedPLCs[0]?.plcInfo ?? null, plcs: parsedPLCs, warnings };
}

/**
 * 综合解析旧 IO 表的 Config 表和 IO点位统计表，得到完整模块配置。
 * 如果缺少相关 sheet，返回 null。
 */
export function parseConfigFromSheet(workbook: XLSX.WorkBook, fileName?: string): ParsedConfigFromSheet | null {
  const moduleSizesByPLC = parseModuleSizesForAllPLCsFromStats(workbook);
  if (moduleSizesByPLC.length === 0) return null;
  const { cabinets, plcInfo, plcs, warnings } = parseConfigSheet(workbook, moduleSizesByPLC);
  if (cabinets.length === 0) return null;

  const fallbackPLCInfo: ParsedPLCInfo = { plcType: 'siemens', plcModel: '', slaveType: 'ET200SP' };
  const parsedPLCs: ParsedPLCConfig[] = plcs.map((plc, index) => ({
    plcInfo: plc.plcInfo || fallbackPLCInfo,
    cabinets: plc.cabinets,
    moduleSizes: plc.moduleSizes || moduleSizesByPLC[index] || moduleSizesByPLC[0],
  }));

  return {
    projectName: fileName ? parseProjectNameFromFileName(fileName) : '',
    plcs: parsedPLCs,
    plcInfo: plcInfo || fallbackPLCInfo,
    cabinets,
    moduleSizes: moduleSizesByPLC[0],
    warnings,
  };
}
