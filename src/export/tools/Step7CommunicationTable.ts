import * as XLSX from 'xlsx-js-style';
import type { DeviceTypeConfig, PLCConfig } from '../../types';
import type { ImportedIODetail } from './IODetailParser';
import { findEquipmentTypeConflicts, normalizeEquipmentIdForConsistency, normalizeEquipmentTypeForConsistency } from './EquipmentTypeConsistency';
import { resolveSignalDeviceAlias } from '../../types';
import { normalizeCabinetName, step7TagColumns } from '../template/WorkbookTemplateContract';
import { getExcelCellString, isExcelCellNonEmpty, isExcelValueNonEmpty } from './ExcelCellUtils';

export type Step7CommunicationTableType = 'step7-400h' | 'tia-1500h';
export type Step7CommunicationCategory = 'EQ' | 'EMO' | 'UVIR' | 'PT_TT' | 'VG' | 'DET_O2' | 'DET' | 'LAU' | 'GE' | 'FAN' | 'MJ' | 'PA';
export type UnknownStep7TypeMapping = Step7CommunicationCategory | 'skip';

export interface Step7CommunicationTemplates {
  step7: XLSX.WorkBook;
  tia1500: XLSX.WorkBook;
  rawStep7?: Uint8Array;
  rawTia1500?: Uint8Array;
}

export interface Step7CommunicationOptions {
  plc: PLCConfig;
  tableType: Step7CommunicationTableType;
  ioDetails: ImportedIODetail[];
  deviceTypes?: readonly DeviceTypeConfig[];
  oxygenExcludedKeys?: readonly string[];
  unknownMappings?: Record<string, UnknownStep7TypeMapping>;
}

export interface Step7CommunicationResult {
  workbook: XLSX.WorkBook;
  warnings: string[];
  statistics: Record<string, number>;
  skippedUnknownTypes: string[];
}

export class UnknownStep7DeviceTypeError extends Error {
  readonly deviceTypes: string[];

  constructor(deviceTypes: string[]) {
    super(`通讯点表中存在未归类设备类型：${deviceTypes.join('、')}`);
    this.name = 'UnknownStep7DeviceTypeError';
    this.deviceTypes = deviceTypes;
  }
}

const DEVICE_SHEET_ORDER: Array<{ category: Step7CommunicationCategory; names: string[] }> = [
  { category: 'EQ', names: ['EQ'] },
  { category: 'EMO', names: ['EMO'] },
  { category: 'UVIR', names: ['UVIR'] },
  { category: 'PT_TT', names: ['PT_TT'] },
  { category: 'VG', names: ['VG '] },
  { category: 'DET_O2', names: ['DET_O2_01'] },
  { category: 'DET', names: ['DET01', 'DET02', 'DET03', 'DET04', 'DET05', 'DET06', 'DET07', 'DET08', 'DET09', 'DET10'] },
  { category: 'LAU', names: ['LAU'] },
  { category: 'GE', names: ['GC&VDB&VMB_1', 'GC&VDB&VMB_2', 'GC&VDB&VMB_3', 'GC&VDB&VMB_4', 'GC&VDB&VMB_5'] },
  { category: 'FAN', names: ['风机'] },
  { category: 'MJ', names: ['门禁  '] },
  { category: 'PA', names: ['广播'] },
];

const CATEGORY_LABELS: Record<Step7CommunicationCategory, string> = {
  EQ: 'EQ/SEI', EMO: 'EMO', UVIR: 'UVIR', PT_TT: 'PT/HT/TT', VG: 'VG/PSG',
  DET_O2: 'DET_O2', DET: 'DET', LAU: 'LAU', GE: 'GE/阀箱/气柜', FAN: '风机', MJ: '门禁', PA: '广播',
};

const CATEGORY_PATTERNS: Record<Step7CommunicationCategory, RegExp> = {
  EQ: /\bEQ\d{2,4}\b/gi,
  EMO: /\bEMO\d{3}\b/gi,
  UVIR: /\bUVIR\d{2,4}\b/gi,
  PT_TT: /\b(?:PT|HT|TT)\d{3}\b/gi,
  VG: /\b(?:VG|PSG)\d{3}\b/gi,
  DET_O2: /\bDET_O2_\d{3}\b/gi,
  DET: /\bDET\d{3,4}\b/gi,
  LAU: /\bLAU\d{3}\b/gi,
  GE: /\bGE\d{4}\b/gi,
  FAN: /\bFAN\d{3}\b/gi,
  MJ: /\b(?:MJ|ACS)\d{3}\b/gi,
  PA: /\b(?:PA|PAS|GB)\d{3}\b/gi,
};

// Auxiliary equipment has separate primary DBs and may only share the reserve.
const SHARED_AUXILIARY_DBS = range(214, 219);
const CATEGORY_DB_RANGES: Record<Step7CommunicationCategory, number[]> = {
  EQ: [],
  EMO: range(121, 129),
  UVIR: range(161, 169),
  PT_TT: range(171, 179),
  VG: range(181, 189),
  DET_O2: [59, 58, 57, 56, 55, 54],
  DET: range(60, 99),
  LAU: range(201, 209),
  GE: range(221, 250),
  FAN: [211, ...SHARED_AUXILIARY_DBS],
  MJ: [212, ...SHARED_AUXILIARY_DBS],
  PA: [213, ...SHARED_AUXILIARY_DBS],
};

type PT_TT_GROUP = 'DRY_VALVE' | 'VMP' | 'PT_HT_TT';

const PT_TT_GROUP_ORDER: PT_TT_GROUP[] = ['DRY_VALVE', 'VMP', 'PT_HT_TT'];

function range(start: number, end: number): number[] {
  const result: number[] = [];
  for (let value = start; value <= end; value += 1) result.push(value);
  return result;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cloneSheet(sheet: XLSX.WorkSheet): XLSX.WorkSheet {
  const result: XLSX.WorkSheet = {};
  Object.entries(sheet).forEach(([key, value]) => {
    result[key] = value && typeof value === 'object' ? cloneJson(value) : value;
  });
  return result;
}

function cloneWorkbook(workbook: XLSX.WorkBook): XLSX.WorkBook {
  const result: XLSX.WorkBook = {
    SheetNames: [...workbook.SheetNames],
    Sheets: {},
    Props: cloneJson(workbook.Props || {}),
    Custprops: cloneJson(workbook.Custprops || {}),
    Workbook: cloneJson(workbook.Workbook || {}),
  };
  workbook.SheetNames.forEach((name) => {
    result.Sheets[name] = cloneSheet(workbook.Sheets[name]);
  });
  return result;
}

function copyWorkbookMetadata(
  result: XLSX.WorkBook,
  selectedTemplate: XLSX.WorkBook,
  step7Template: XLSX.WorkBook,
  tiaTemplate: XLSX.WorkBook,
): void {
  // xlsx-js-style needs the workbook-level style/theme tables when writing a
  // workbook assembled from cloned sheets. Without them it keeps values and
  // formulas but normalizes fills, borders and fonts to the default style.
  (['Styles', 'Themes', 'SSF', 'Directory', 'Strings', 'Deps', 'keys', 'files'] as const).forEach((key) => {
    const value = selectedTemplate[key];
    if (value !== undefined) (result as unknown as Record<string, unknown>)[key] = key === 'files' ? value : cloneJson(value);
  });

  const metadataByName = new Map<string, Record<string, unknown>>();
  [step7Template, tiaTemplate].forEach((template) => {
    (template.Workbook?.Sheets || []).forEach((sheet) => {
      metadataByName.set(String(sheet.name), cloneJson(sheet as unknown as Record<string, unknown>));
    });
  });
  const fallbackMetadata = new Map<string, Record<string, unknown>>([
    ...metadataByName.entries(),
  ]);
  result.Workbook = cloneJson(selectedTemplate.Workbook || {});
  result.Workbook.Sheets = result.SheetNames.map((name, index) => {
    const existing = metadataByName.get(name)
      || metadataByName.get(name.replace(/^(EMO|UVIR|LAU)_\d+$/, '$1'))
      || (name.startsWith('DET_O2_') ? metadataByName.get('DET_O2_01') : undefined)
      || (name.startsWith('DET') ? metadataByName.get('DET10') : undefined)
      || (name.startsWith('GC&VDB&VMB_') ? metadataByName.get('GC&VDB&VMB_5') : undefined)
      || (name.startsWith('PT_TT') ? metadataByName.get('PT_TT') : undefined)
      || (name.startsWith('VG') ? metadataByName.get('VG ') : undefined)
      || (name.startsWith('风机') ? metadataByName.get('风机') : undefined)
      || (name.startsWith('门禁') ? metadataByName.get('门禁  ') : undefined)
      || (name.startsWith('广播') ? metadataByName.get('广播') : undefined)
      || fallbackMetadata.values().next().value
      || {};
    return { ...cloneJson(existing), name, sheetId: String(index + 1), sheetid: String(index + 1), id: `rId${index + 1}`, Hidden: existing.Hidden ?? 0 };
  });
}

function appendSheet(workbook: XLSX.WorkBook, name: string, sheet: XLSX.WorkSheet): void {
  if (workbook.SheetNames.includes(name)) throw new Error(`通讯点表工作表名称重复：${name}`);
  workbook.SheetNames.push(name);
  workbook.Sheets[name] = sheet;
}

function cellText(sheet: XLSX.WorkSheet, row: number, column: number): string {
  return String(sheet[XLSX.utils.encode_cell({ r: row, c: column })]?.v ?? '').trim();
}

function findTagColumns(sheet: XLSX.WorkSheet) {
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  for (let row = range.s.r; row <= Math.min(range.e.r, range.s.r + 8); row += 1) {
    const columns = step7TagColumns(sheet, row);
    if (columns?.scadaColumn !== undefined) return { headerRow: row, ...columns };
  }
  throw new Error('设备模板须在 A、B 列提供 SCADA-Tagname、IO-LIST-Tagname，并在 C 或 E 列提供唯一的 PLC-Tagname');
}

function getDbNumber(sheet: XLSX.WorkSheet): number | null {
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  for (let row = range.s.r; row <= Math.min(range.e.r, 3); row += 1) {
    for (let column = range.s.c; column <= range.e.c; column += 1) {
      const match = cellText(sheet, row, column).match(/^DB\s*(\d+)\s*-/i);
      if (match) return Number(match[1]);
    }
  }
  return null;
}

function getStructureRows(sheet: XLSX.WorkSheet, category: Step7CommunicationCategory) {
  const columns = findTagColumns(sheet);
  const { headerRow, structureColumn } = columns;
  const pattern = CATEGORY_PATTERNS[category];
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  const rows: number[] = [];
  let masterRow: number | undefined;
  let firstId: number | null = null;
  for (let row = headerRow + 1; row <= range.e.r; row += 1) {
    const value = cellText(sheet, row, structureColumn);
    if (category === 'EMO' && /^GMS_GASRM_EMO(?:_\d+)?_MASTER$/.test(value)) masterRow = row;
    const match = value.match(pattern);
    if (!match) continue;
    const numberMatch = value.match(/(\d{2,4})$/);
    if (!numberMatch) continue;
    const number = Number(numberMatch[1]);
    if (firstId === null) firstId = number;
    rows.push(row);
  }
  if (!rows.length) throw new Error(`${category} 模板的 PLC-Tagname 列没有可用结构体行`);
  return { ...columns, rows, firstId, masterRow };
}

function categoryForEquipmentType(rawType: string, deviceTypes: readonly DeviceTypeConfig[] = []): Step7CommunicationCategory | null {
  const normalized = normalizeEquipmentTypeForConsistency(rawType);
  const alias = resolveSignalDeviceAlias(rawType).trim().toLocaleUpperCase().replace(/\s+/g, '');
  if (normalized === 'TEST' || normalized === 'PANEL' || normalized === 'POWER' || !normalized) return null;
  if (normalized === 'SEI' || normalized === 'EQ') return 'EQ';
  if (normalized === 'EMO') return 'EMO';
  if (normalized === 'UVIR') return 'UVIR';
  if (normalized === 'PT' || normalized === 'HT' || normalized === 'TT' || normalized === 'HEATER') return 'PT_TT';
  if (normalized === 'VG' || normalized === 'PSG') return 'VG';
  if (normalized === 'DET_O2') return 'DET_O2';
  if (normalized === 'DET') return 'DET';
  if (normalized === 'LAU') return 'LAU';
  if (normalized === 'GASCABINET' || normalized === 'GC' || normalized === 'GR' || normalized === 'BSGS' || normalized === 'BSGR') return 'GE';
  if (['VDB', 'VMB', 'VDP', 'VMP'].includes(normalized)) return isDryContactValve(rawType, deviceTypes) ? 'PT_TT' : 'GE';
  if (normalized === 'EEF' || normalized === 'FAN' || alias === 'FAN') return 'FAN';
  if (normalized === 'MJ' || normalized === 'ACS') return 'MJ';
  if (normalized === 'PA' || normalized === 'PAS' || normalized === 'GB') return 'PA';
  return null;
}

function containsOxygenMarker(value: string): boolean {
  return /(?:^|[_\-\s])O2(?:[_\-\s]|$)/i.test(value.trim());
}

export function getStep7IODetailKey(detail: ImportedIODetail): string {
  return `${detail.sheetName}::${detail.row}`;
}

export function isStep7OxygenDetectorCandidate(detail: ImportedIODetail): boolean {
  const normalizedType = normalizeEquipmentTypeForConsistency(detail.equipmentType);
  return (normalizedType === 'DET' || normalizedType === 'DET_O2')
    && (normalizedType === 'DET_O2' || containsOxygenMarker(detail.equipmentId) || containsOxygenMarker(detail.tagName));
}

function categoryForDetail(
  detail: ImportedIODetail,
  deviceTypes: readonly DeviceTypeConfig[],
  oxygenExcludedKeys: ReadonlySet<string> = new Set(),
): Step7CommunicationCategory | null {
  const rawType = normalizeEquipmentTypeForConsistency(detail.equipmentType);
  const category = categoryForEquipmentType(rawType, deviceTypes);
  if (category === 'DET' && isStep7OxygenDetectorCandidate(detail) && !oxygenExcludedKeys.has(getStep7IODetailKey(detail))) {
    return 'DET_O2';
  }
  return category;
}

// 保留公式原文。同步内置模板两种 A 列公式的缓存，避免未重算的预览仍显示 PLC 编号。
function refreshScadaResults(sheet: XLSX.WorkSheet): void {
  for (const cell of Object.values(sheet)) {
    if (!cell?.f) continue;
    const length = /^LEN\((A\d+)\)$/i.exec(cell.f);
    const name = /^INDEX\(A:A,ROW\([A-Z]+(\d+)\)\/(\d+)\+2\)&\$([A-Z]+)\$(\d+)$/i.exec(cell.f);
    if (length) {
      cell.v = String(sheet[length[1]]?.v ?? '').length;
    } else if (name) {
      const row = Math.floor(Number(name[1]) / Number(name[2])) + 2;
      cell.v = String(sheet[`A${row}`]?.v ?? '') + String(sheet[name[3] + name[4]]?.v ?? '');
    } else continue;
    delete cell.w;
  }
}

function fillCommunicationTags(sheet: XLSX.WorkSheet, name: string, structure: ReturnType<typeof getStructureRows>, values: string[]) {
  const { scadaColumn, tagColumn, structureColumn, rows, masterRow } = structure;
  const write = (row: number, column: number, value: string) => {
    const address = XLSX.utils.encode_cell({ r: row, c: column });
    const cell = sheet[address];
    // 原模板 A 列预填同一行的 PLC 编号，只有这种占位文本可以替换。
    const placeholder = column === scadaColumn && getExcelCellString(cell) === cellText(sheet, row, structureColumn);
    if (cell?.f || (isExcelCellNonEmpty(cell) && !placeholder && cell.v !== value)) {
      throw new Error(`${name}!${address} 已有数据，无法写入通讯标签`);
    }
    sheet[address] = { t: 's', v: value, s: cell?.s, z: cell?.z };
  };
  let written = 0;
  rows.forEach((row, index) => {
    const value = values[index] ?? '';
    write(row, tagColumn, value);
    write(row, scadaColumn, value);
    if (isExcelValueNonEmpty(value)) written++;
  });
  if (written !== values.length) throw new Error(`${name} 计划写入 ${values.length} 个通讯点，实际写入 ${written} 个`);
  // 主 EMO 有独立的固定结构体，不占用普通 EMO 的分配名额。
  if (masterRow !== undefined) write(masterRow, scadaColumn, cellText(sheet, masterRow, tagColumn));
  refreshScadaResults(sheet);
}

function dbCandidates(category: Step7CommunicationCategory, used: Set<number>): number[] {
  return CATEGORY_DB_RANGES[category].filter((value) => !used.has(value));
}

function sheetNameFor(category: Step7CommunicationCategory, sequence: number, templateName: string): string {
  if (sequence === 1) return templateName;
  if (category === 'DET') return `DET${String(sequence).padStart(2, '0')}`;
  if (category === 'DET_O2') return `DET_O2_${String(sequence).padStart(2, '0')}`;
  if (category === 'GE') return `GC&VDB&VMB_${sequence}`;
  if (category === 'VG') return `VG_${sequence}`;
  if (category === 'PT_TT') return `PT_TT_${sequence}`;
  if (category === 'FAN') return `风机_${sequence}`;
  if (category === 'MJ') return `门禁_${sequence}`;
  if (category === 'PA') return `广播_${sequence}`;
  return `${templateName}_${sequence}`;
}

function replaceClonedSheetTokens(
  sheet: XLSX.WorkSheet,
  category: Step7CommunicationCategory,
  oldDb: number,
  newDb: number,
  oldFirstId: number,
  newFirstId: number,
  oldSheetName: string,
  newSheetName: string,
): void {
  const idOffset = newFirstId - oldFirstId;
  const pattern = CATEGORY_PATTERNS[category];
  // LAU、EMO 等 Sheet 名也是结构体前缀。复制时保留后接编号的前缀供下面单独续编。
  const sheetToken = new RegExp(oldSheetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\d)', 'g');
  Object.values(sheet).forEach((value) => {
    if (!value || typeof value !== 'object') return;
    const cell = value as XLSX.CellObject;
    if (typeof cell.v === 'string') {
      // 明细公式缓存用 DB59,REAL82 或 DB59,X117.4，扩表时也要跟随结构体所在 DB。
      cell.v = cell.v
        .replace(new RegExp(`DB\\s*${oldDb}(?=\\s*[-.,])`, 'gi'), `DB${newDb}`)
        .replace(new RegExp(`FC\\s*${oldDb}(?=\\D|$)`, 'gi'), `FC${newDb}`)
        .replace(sheetToken, newSheetName)
        .replace(pattern, (match) => {
          const numberMatch = match.match(/(\d{2,4})$/);
          if (!numberMatch) return match;
          const width = numberMatch[1].length;
          return `${match.slice(0, -width)}${String(Number(numberMatch[1]) + idOffset).padStart(width, '0')}`;
        });
    }
    if (typeof cell.f === 'string') {
      cell.f = cell.f.replace(new RegExp(`DB\\s*${oldDb}(?=\\s*[-.])`, 'gi'), `DB${newDb}`);
    }
  });
}

function addBaseSheets(result: XLSX.WorkBook, step7: XLSX.WorkBook, tia1500: XLSX.WorkBook, tableType: Step7CommunicationTableType): void {
  const base400 = ['CPU', 'DP', 'Sation_FLT', '全局变量'];
  if (tableType === 'step7-400h') {
    base400.forEach((name) => {
      const sheet = step7.Sheets[name];
      if (!sheet) throw new Error(`400H 模板缺少基础工作表“${name}”`);
      appendSheet(result, name, cloneSheet(sheet));
    });
    return;
  }
  const cpuSheet = tia1500.Sheets['CPU及从站'];
  if (!cpuSheet) throw new Error('1500H 模板缺少“CPU及从站”工作表');
  appendSheet(result, 'CPU及从站', cloneSheet(cpuSheet));
  const globalSheet = step7.Sheets['全局变量'];
  if (!globalSheet) throw new Error('400H 模板缺少“全局变量”工作表');
  appendSheet(result, '全局变量', cloneSheet(globalSheet));
}

function normalizedTypeToken(value: string): string {
  return normalizeEquipmentTypeForConsistency(value).replace(/\s+/g, '');
}

function deviceTypeConfigFor(rawType: string, deviceTypes: readonly DeviceTypeConfig[]): DeviceTypeConfig | undefined {
  const normalized = normalizedTypeToken(rawType);
  return deviceTypes.find((deviceType) => {
    const candidates = [deviceType.name, ...(deviceType.aliases || [])].map(normalizedTypeToken);
    if (candidates.includes(normalized)) return true;
    // The built-in device configuration calls HT/TT “Heater”. Keep those
    // aliases in the configured device-type order.
    return (normalized === 'HT' || normalized === 'TT')
      && (deviceType.id.toLocaleLowerCase() === 'heater' || normalizedTypeToken(deviceType.name) === 'HEATER');
  });
}

function isDryContactValve(rawType: string, deviceTypes: readonly DeviceTypeConfig[]): boolean {
  const normalized = normalizedTypeToken(rawType);
  if (!['VDB', 'VDP', 'VMB', 'VMP'].includes(normalized)) return false;
  const config = deviceTypeConfigFor(rawType, deviceTypes);
  if (!config) return false;
  const selectedPreset = config.presetConfigs?.find((preset) => preset.name === config.selectedPresetName);
  return config.currentConfigType === 'dry-contact' || selectedPreset?.configType === 'dry-contact';
}

function ptTtGroupForEquipmentType(rawType: string, deviceTypes: readonly DeviceTypeConfig[]): PT_TT_GROUP {
  const normalized = normalizedTypeToken(rawType);
  if (normalized === 'VMP' && isDryContactValve(rawType, deviceTypes)) return 'VMP';
  if (['VDB', 'VDP', 'VMB'].includes(normalized) && isDryContactValve(rawType, deviceTypes)) return 'DRY_VALVE';
  return 'PT_HT_TT';
}

function deviceTypeOrder(rawType: string, deviceTypes: readonly DeviceTypeConfig[]): number {
  const index = deviceTypes.indexOf(deviceTypeConfigFor(rawType, deviceTypes) as DeviceTypeConfig);
  return index >= 0 ? index : deviceTypes.length;
}

function sortDetailsForCommunication(
  details: ImportedIODetail[],
  plc: PLCConfig,
  deviceTypes: readonly DeviceTypeConfig[],
): ImportedIODetail[] {
  const cabinetOrder = new Map<string, number>();
  plc.cabinets.forEach((cabinet, index) => cabinetOrder.set(normalizeCabinetName(cabinet.name), index));
  return details
    .map((detail, sourceOrder) => ({ detail, sourceOrder }))
    .sort((left, right) => {
      const typeOrder = deviceTypeOrder(left.detail.equipmentType, deviceTypes) - deviceTypeOrder(right.detail.equipmentType, deviceTypes);
      if (typeOrder !== 0) return typeOrder;
      const leftCabinet = cabinetOrder.get(normalizeCabinetName(left.detail.cabinetName)) ?? Number.MAX_SAFE_INTEGER;
      const rightCabinet = cabinetOrder.get(normalizeCabinetName(right.detail.cabinetName)) ?? Number.MAX_SAFE_INTEGER;
      if (leftCabinet !== rightCabinet) return leftCabinet - rightCabinet;
      return left.sourceOrder - right.sourceOrder;
    })
    .map(({ detail }) => detail);
}

function buildDeviceRows(
  details: ImportedIODetail[],
  category: Step7CommunicationCategory,
  unknownMappings: Record<string, UnknownStep7TypeMapping>,
  plc: PLCConfig,
  deviceTypes: readonly DeviceTypeConfig[],
  oxygenExcludedKeys: ReadonlySet<string>,
): string[] {
  const active = sortDetailsForCommunication(details.filter((detail) => {
    if (detail.cancelled) return false;
    const raw = normalizeEquipmentTypeForConsistency(detail.equipmentType);
    return (categoryForDetail(detail, deviceTypes, oxygenExcludedKeys) || (unknownMappings[raw] === 'skip' ? null : unknownMappings[raw])) === category;
  }), plc, deviceTypes);
  if (category === 'GE') {
    return active.filter((detail) => detail.ioType === 'DO' && detail.tagName).map((detail) => detail.tagName);
  }
  const groups = new Map<string, string>();
  active.forEach((detail) => {
    if (!detail.equipmentId) throw new Error(`${detail.sheetName} 第${detail.row}行缺少 Equipment ID，无法生成${CATEGORY_LABELS[category]}通讯结构体`);
    const key = normalizeEquipmentIdForConsistency(detail.equipmentId);
    if (!groups.has(key)) groups.set(key, detail.equipmentId);
  });
  return [...groups.values()];
}

function buildPtTtRows(
  details: ImportedIODetail[],
  unknownMappings: Record<string, UnknownStep7TypeMapping>,
  plc: PLCConfig,
  deviceTypes: readonly DeviceTypeConfig[],
  oxygenExcludedKeys: ReadonlySet<string>,
): { groups: Record<PT_TT_GROUP, string[]>; ordered: string[] } {
  const active = sortDetailsForCommunication(details.filter((detail) => {
    if (detail.cancelled) return false;
    if (detail.ioType !== 'AI' || !detail.tagName) return false;
    const raw = normalizeEquipmentTypeForConsistency(detail.equipmentType);
    const category = categoryForDetail(detail, deviceTypes, oxygenExcludedKeys) || (unknownMappings[raw] === 'skip' ? null : unknownMappings[raw]);
    return category !== 'EQ' && category !== 'DET' && category !== 'DET_O2' && Boolean(category);
  }), plc, deviceTypes);
  const groups: Record<PT_TT_GROUP, string[]> = { DRY_VALVE: [], VMP: [], PT_HT_TT: [] };
  const ordered: string[] = [];
  active.forEach((detail) => {
    if (!detail.equipmentId) throw new Error(`${detail.sheetName} 第${detail.row}行缺少 Equipment ID，无法生成${CATEGORY_LABELS.PT_TT}通讯结构体`);
    const value = detail.tagName.trim();
    if (!value) throw new Error(`${detail.sheetName} 第${detail.row}行缺少 TagName-SCADA，无法生成${CATEGORY_LABELS.PT_TT}通讯结构体`);
    groups[ptTtGroupForEquipmentType(detail.equipmentType, deviceTypes)].push(value);
    ordered.push(value);
  });
  return { groups, ordered };
}

function generateCategorySheets(
  result: XLSX.WorkBook,
  template: XLSX.WorkBook,
  category: Step7CommunicationCategory,
  values: string[],
  usedDb: Set<number>,
  warnings: string[],
): number {
  const definition = DEVICE_SHEET_ORDER.find((item) => item.category === category)!;
  const existing = definition.names.filter((name) => Boolean(template.Sheets[name]));
  if (!existing.length) throw new Error(`400H 模板缺少${CATEGORY_LABELS[category]}设备工作表`);
  const profiles = existing.map((name) => {
    const sheet = template.Sheets[name];
    const structure = getStructureRows(sheet, category);
    return { name, sheet, structure, db: getDbNumber(sheet) };
  });
  profiles.forEach((profile) => {
    if (profile.db !== null) usedDb.add(profile.db);
  });
  const capacity = profiles.reduce((sum, profile) => sum + profile.structure.rows.length, 0);
  if (values.length > capacity) {
    let total = capacity;
    while (total < values.length) {
      const previous = profiles[profiles.length - 1];
      const nextDb = dbCandidates(category, usedDb)[0];
      if (nextDb === undefined) throw new Error(`${CATEGORY_LABELS[category]} 需要 ${values.length} 个结构体，模板与允许 DB 号段不足`);
      const oldFirstId = previous.structure.firstId ?? 1;
      const nextSheetName = sheetNameFor(category, profiles.length + 1, existing[0]);
      const clone = cloneSheet(previous.sheet);
      const cloneStructure = getStructureRows(clone, category);
      const nextFirstId = (profiles[profiles.length - 1].structure.firstId ?? 1) + cloneStructure.rows.length;
      replaceClonedSheetTokens(clone, category, previous.db ?? nextDb, nextDb, oldFirstId, nextFirstId, previous.name, nextSheetName);
      profiles.push({ name: nextSheetName, sheet: clone, structure: getStructureRows(clone, category), db: nextDb });
      usedDb.add(nextDb);
      total += cloneStructure.rows.length;
    }
  }
  let offset = 0;
  profiles.forEach((profile) => {
    const sheet = cloneSheet(profile.sheet);
    const count = Math.min(profile.structure.rows.length, Math.max(0, values.length - offset));
    fillCommunicationTags(sheet, profile.name, profile.structure, values.slice(offset, offset + count));
    appendSheet(result, profile.name, sheet);
    offset += count;
  });
  if (offset !== values.length) throw new Error(`${category} 通讯结构体数量与计划不一致`);
  if (values.length === 0) warnings.push(`${CATEGORY_LABELS[category]} 当前没有有效 IO 点位，保留空白模板 Sheet`);
  return offset;
}

function generatePtTtSheets(
  result: XLSX.WorkBook,
  template: XLSX.WorkBook,
  groups: Record<PT_TT_GROUP, string[]>,
  orderedValues: string[],
  usedDb: Set<number>,
  warnings: string[],
): number {
  const templateName = 'PT_TT';
  const templateSheet = template.Sheets[templateName];
  if (!templateSheet) throw new Error('400H 模板缺少 PT/HT/TT 设备工作表');
  const templateStructure = getStructureRows(templateSheet, 'PT_TT');
  const capacity = templateStructure.rows.length;

  const total = PT_TT_GROUP_ORDER.reduce((sum, group) => sum + groups[group].length, 0);
  if (total === 0) warnings.push('PT/HT/TT 当前没有有效 IO 点位，保留空白模板 Sheet');

  // A single DB is kept unified whenever it can hold all PT/HT/TT and
  // dry-contact valve structures. Splitting is only activated after the
  // combined PT_TT capacity is exceeded.
  if (total <= capacity) {
    const sheet = cloneSheet(templateSheet);
    fillCommunicationTags(sheet, templateName, templateStructure, orderedValues);
    appendSheet(result, templateName, sheet);
    const db = getDbNumber(templateSheet);
    if (db !== null) usedDb.add(db);
    return total;
  }

  const availableDbs = CATEGORY_DB_RANGES.PT_TT.filter((db) => !usedDb.has(db));
  let dbIndex = 0;
  let globalStructureOffset = 0;
  let generatedCount = 0;
  const groupNames: Record<PT_TT_GROUP, string> = {
    DRY_VALVE: 'PT_TT_DRY',
    VMP: 'PT_TT_VMP',
    PT_HT_TT: 'PT_TT',
  };

  for (const group of PT_TT_GROUP_ORDER) {
    const values = groups[group];
    for (let offset = 0; offset < values.length || (values.length === 0 && offset === 0); offset += capacity) {
      if (values.length === 0) break;
      const db = availableDbs[dbIndex];
      if (db === undefined) throw new Error(`PT/HT/TT 需要的 DB 数量超过预留号段 DB171–DB179`);
      const sequence = Math.floor(offset / capacity) + 1;
      const name = group === 'PT_HT_TT' && sequence === 1 ? templateName : `${groupNames[group]}_${String(sequence).padStart(2, '0')}`;
      const sheet = cloneSheet(templateSheet);
      replaceClonedSheetTokens(sheet, 'PT_TT', 171, db, 1, globalStructureOffset + 1, templateName, name);
      const structure = getStructureRows(sheet, 'PT_TT');
      fillCommunicationTags(sheet, name, structure, values.slice(offset, offset + capacity));
      appendSheet(result, name, sheet);
      usedDb.add(db);
      dbIndex += 1;
      globalStructureOffset += capacity;
      generatedCount += Math.min(capacity, values.length - offset);
    }
  }
  if (generatedCount !== total) throw new Error('PT/HT/TT 通讯结构体数量与计划不一致');
  return generatedCount;
}

export function getStep7CategoryLabel(category: Step7CommunicationCategory): string {
  return CATEGORY_LABELS[category];
}

export function getStep7SupportedCategories(): Step7CommunicationCategory[] {
  return DEVICE_SHEET_ORDER.map((item) => item.category);
}

export function getStep7TypeOptions(): Array<{ value: UnknownStep7TypeMapping; label: string }> {
  return [
    ...getStep7SupportedCategories().map((category) => ({ value: category as UnknownStep7TypeMapping, label: CATEGORY_LABELS[category] })),
    { value: 'skip', label: '跳过该设备类型' },
  ];
}

export function generateStep7CommunicationTable(
  templates: Step7CommunicationTemplates,
  options: Step7CommunicationOptions,
): Step7CommunicationResult {
  if (options.plc.plcType !== 'siemens') throw new Error('STEP7通讯点表仅支持西门子 PLC，AB PLC 不支持生成');
  const details = options.ioDetails.filter((detail) => !detail.cancelled);
  const conflicts = findEquipmentTypeConflicts(details.map((detail) => ({
    equipmentId: detail.equipmentId,
    equipmentType: detail.equipmentType,
    sheet: detail.sheetName,
    row: detail.row,
  })));
  if (conflicts.length) throw new Error(`IO-List 中存在同一设备归属于多个设备类型：${conflicts.map((conflict) => conflict.equipmentId).join('、')}`);

  const mappings = options.unknownMappings || {};
  const deviceTypes = options.deviceTypes || [];
  const oxygenExcludedKeys = new Set(options.oxygenExcludedKeys || []);
  const unknown = [...new Set(details.map((detail) => normalizeEquipmentTypeForConsistency(detail.equipmentType)).filter((type) => type && !categoryForEquipmentType(type, deviceTypes) && type !== 'TEST' && type !== 'PANEL' && type !== 'POWER'))];
  const unresolved = unknown.filter((type) => !mappings[type]);
  if (unresolved.length) throw new UnknownStep7DeviceTypeError(unresolved);
  const skippedUnknownTypes = unknown.filter((type) => mappings[type] === 'skip');
  const mappedDetails = details.map((detail) => {
    const raw = normalizeEquipmentTypeForConsistency(detail.equipmentType);
    const mapped = categoryForDetail(detail, deviceTypes, oxygenExcludedKeys) || (mappings[raw] === 'skip' ? null : mappings[raw]);
    return { detail, category: mapped };
  }).filter((item): item is { detail: ImportedIODetail; category: Step7CommunicationCategory } => Boolean(item.category));

  const template = options.tableType === 'step7-400h' ? templates.step7 : templates.tia1500;
  const result: XLSX.WorkBook = { SheetNames: [], Sheets: {} };
  addBaseSheets(result, templates.step7, templates.tia1500, options.tableType);
  const warnings: string[] = [];
  const usedDb = new Set<number>();
  result.SheetNames.forEach((name) => {
    const db = getDbNumber(result.Sheets[name]);
    if (db !== null) usedDb.add(db);
  });
  const statistics: Record<string, number> = {};
  DEVICE_SHEET_ORDER.forEach(({ category }) => {
    const categoryDetails = mappedDetails.filter((item) => item.category === category).map((item) => item.detail);
    if (category === 'PT_TT') {
      const ptTtRows = buildPtTtRows(mappedDetails.map((item) => item.detail), mappings, options.plc, deviceTypes, oxygenExcludedKeys);
      const total = generatePtTtSheets(result, templates.step7, ptTtRows.groups, ptTtRows.ordered, usedDb, warnings);
      statistics[category] = total;
      return;
    }
    const values = buildDeviceRows(categoryDetails, category, mappings, options.plc, deviceTypes, oxygenExcludedKeys);
    statistics[category] = values.length;
    generateCategorySheets(result, templates.step7, category, values, usedDb, warnings);
  });
  copyWorkbookMetadata(result, template, templates.step7, templates.tia1500);
  return { workbook: result, warnings, statistics, skippedUnknownTypes };
}

async function loadTemplate(url: URL): Promise<XLSX.WorkBook> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`无法读取通讯点表模板：${response.status}`);
  return XLSX.read(await response.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
}

export async function loadBuiltInStep7CommunicationTemplates(): Promise<Step7CommunicationTemplates> {
  const step7Url = new URL('../../../模板文件/模版程序-SCADA-CPU通讯点表STEP7.xlsx', import.meta.url);
  const tia1500Url = new URL('../../../模板文件/CPU通讯点表1500首个sheet.xlsx', import.meta.url);
  const [step7Response, tiaResponse] = await Promise.all([fetch(step7Url), fetch(tia1500Url)]);
  if (!step7Response.ok || !tiaResponse.ok) throw new Error('无法读取通讯点表模板');
  const [rawStep7, rawTia1500] = await Promise.all([step7Response.arrayBuffer(), tiaResponse.arrayBuffer()]);
  const step7 = XLSX.read(rawStep7, { type: 'array', cellStyles: true, bookFiles: true });
  const tia1500 = XLSX.read(rawTia1500, { type: 'array', cellStyles: true, bookFiles: true });
  return { step7, tia1500, rawStep7: new Uint8Array(rawStep7), rawTia1500: new Uint8Array(rawTia1500) };
}
