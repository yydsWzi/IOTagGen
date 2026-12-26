/**
 * 电力负载表解析工具
 *
 * 解析电力负载表 Excel，每个 Sheet 对应一个 Power Panel
 */

import * as XLSX from 'xlsx-js-style';
import type { PowerCableImportResult, PowerPanelMeta, PowerLoadRow, PowerCableSourceSheet, PowerCableSourceColumn } from '../../types/powerCable';
import { POWER_LOAD_HEADERS as H } from '../template/WorkbookTemplateContract';
import { getExcelCellString, hasExcelCellStrikethrough, isExcelCellNonEmpty, restoreImportedStrikethrough } from './ExcelCellUtils';
import { restoreBiff8Strikethrough } from './Biff8Strikethrough';

/** 从元信息行提取键值对 */
function extractMetaValue(cellValue: unknown): string {
  if (cellValue == null) return '';
  return String(cellValue).trim();
}

/** 安全读取数字 */
function safeNumber(val: unknown): number | null {
  if (val == null || val === '') return null;
  const n = Number(val);
  return isNaN(n) ? null : n;
}

/** 读取指定单元格的值 */
function getCellValue(sheet: XLSX.WorkSheet, r: number, c: number): unknown {
  const addr = XLSX.utils.encode_cell({ r, c });
  return sheet[addr]?.v;
}

function readCableRemark(cell: XLSX.CellObject | undefined): string {
  if (!cell || !isExcelCellNonEmpty(cell)) return '';
  // 文本保留空格和换行，数值保留源表中可见的格式（如工单号的前导零）。
  return typeof cell.v === 'string' ? cell.v : XLSX.utils.format_cell(cell);
}

/** 合并标签单元格后，元信息值可能位于跨列合并区域之外；向右找首个非空值。 */
function getNextRowValue(sheet: XLSX.WorkSheet, r: number, c: number, endColumn: number): string {
  for (let column = c + 1; column <= endColumn; column += 1) {
    const value = extractMetaValue(getCellValue(sheet, r, column));
    if (value) return value;
  }
  return '';
}

const cableHeader = /线型|线径|(?:电缆|线缆)\s*(?:型号|规格)|^(?:电缆|线缆|CABLE)$|\bCABLE\s+(?:TYPE|SIZE|SPEC(?:IFICATION)?)\b/i;
const remarkHeader = /备注|\b(?:remarks?|notes?)\b/i;
const cableModel = /(?:^|[^A-Z0-9])(?:YJYR?|YJY|YJVR?|YJV22|YJLV|BVR|BV|RVV[P]?|KVVR[P]?|KVV[P]?|VV22|VV|VVR)(?![A-Z0-9])/i;
const normalizeHeader = (value: string) => value.normalize('NFKC').toUpperCase();

function looksLikeCable(value: string) {
  const text = value.normalize('NFKC');
  return cableModel.test(text) && /(?:\d+\s*[*×x]\s*)?\d+(?:\.\d+)?\s*mm\s*2\b/i.test(text);
}

/** 解析单个 Sheet */
function parseSheet(sheet: XLSX.WorkSheet, sheetName: string, selectCable: boolean): PowerCableSourceSheet | undefined {
  const warnings: string[] = [];
  const ref = sheet['!ref'];
  if (!ref) {
    return undefined;
  }
  const range = XLSX.utils.decode_range(ref);

  let meta: PowerPanelMeta = {
    title: '',
    panelName: sheetName,
    powerType: '',
    location: '',
    powerSource: '',
    panelNo: '',
  };

  let headerRow = -1;
  const colMap = new Map<string, number>();

  for (let r = range.s.r; r <= range.e.r; r++) {
    // 读取整行文本
    let rowText = '';
    for (let c = range.s.c; c <= range.e.c; c++) {
      rowText += (extractMetaValue(getCellValue(sheet, r, c)) + ' ');
    }
    rowText = rowText.trim();

    // 提取元信息
    if (rowText.includes('Power Panel Name')) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const v = extractMetaValue(getCellValue(sheet, r, c));
        if (v.includes('Power Panel Name')) {
          const nextV = getNextRowValue(sheet, r, c, range.e.c);
          if (nextV) meta.panelName = nextV;
          break;
        }
      }
    }
    if (rowText.includes('Power Type')) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const v = extractMetaValue(getCellValue(sheet, r, c));
        if (v.includes('Power Type')) {
          const nextV = getNextRowValue(sheet, r, c, range.e.c);
          if (nextV) meta.powerType = nextV;
          break;
        }
      }
    }
    if (rowText.includes('Location')) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const v = extractMetaValue(getCellValue(sheet, r, c));
        if (v.includes('Location')) {
          const nextV = getNextRowValue(sheet, r, c, range.e.c);
          if (nextV) meta.location = nextV;
          break;
        }
      }
    }

    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const label = extractMetaValue(getCellValue(sheet, r, c));
      if (label.includes('Power Source') && !meta.powerSource) meta.powerSource = getNextRowValue(sheet, r, c, range.e.c);
      if ((label.includes('Panel NO.') || label.includes('Panel No.')) && !meta.panelNo) meta.panelNo = getNextRowValue(sheet, r, c, range.e.c);
    }

    // 提取标题行（包含 4P 或 UPS 等关键字的第一行）
    if (!meta.title && (rowText.includes('4P') || rowText.includes('UPS') || rowText.includes('Normal'))) {
      const firstCell = extractMetaValue(getCellValue(sheet, r, range.s.c));
      if (firstCell) meta.title = firstCell;
    }

    // 检测数据表头行（包含 Name 列）
    if (headerRow === -1) {
      const rowColumns = new Map<string, number>();
      for (let c = range.s.c; c <= range.e.c; c++) {
        const value = extractMetaValue(getCellValue(sheet, r, c));
        if (value) rowColumns.set(normalizeHeader(value), c);
      }
      // 汇总表可能也有 Name 列，但不是设备负载明细；用负载表特征列组合识别。
      const requiredHeaders = [H.name, H.poles, H.brand, H.ratedCurrent, H.breakingCapacity, H.kw, H.r, H.device];
      if (requiredHeaders.every((header) => rowColumns.has(header))) {
        if (rowColumns.has(H.s) !== rowColumns.has(H.t)) {
          if (selectCable) throw new Error(`工作表「${sheetName}」的电流列不完整。请统一所有盘柜的列结构，使用 R/S/T 或仅 R。`);
          continue;
        }
        headerRow = r;
        meta.currentLayout = rowColumns.has(H.s) ? 'phase-columns' : 'single-current';
        rowColumns.forEach((column, header) => colMap.set(header, column));
        break;
      }
    }
  }

  if (headerRow === -1) return undefined;
  if (!meta.title && meta.currentLayout === 'single-current') {
    for (let r = range.s.r; r < headerRow && !meta.title; r++) {
      for (let c = range.s.c; c <= range.e.c && !meta.title; c++) {
        const value = getExcelCellString(sheet[XLSX.utils.encode_cell({ r, c })]);
        if (/DC\s*24\s*V|24\s*V\s*DC/i.test(value)) meta.title = value;
      }
    }
  }

  const remarkColumn = colMap.get(H.remark) ?? [...colMap].find(([header]) => remarkHeader.test(header))?.[1];

  // 从表头下一行开始解析数据
  const rows: PowerLoadRow[] = [];
  for (let r = headerRow + 1; r <= range.e.r; r++) {
    const nameVal = extractMetaValue(getCellValue(sheet, r, colMap.get(H.name)!));
    // 跳过空行
    if (!nameVal && !extractMetaValue(getCellValue(sheet, r, colMap.get(H.device)!))) {
      continue;
    }

    const col = (key: string) => {
      const column = colMap.get(key);
      return column === undefined ? undefined : getCellValue(sheet, r, column);
    };

    const remark = selectCable && remarkColumn !== undefined
      ? readCableRemark(sheet[XLSX.utils.encode_cell({ r, c: remarkColumn })])
      : extractMetaValue(col(H.remark));
    rows.push({
      name: nameVal,
      poles: safeNumber(col(H.poles)),
      brand: extractMetaValue(col(H.brand)),
      breakingCapacity: safeNumber(col(H.breakingCapacity) ?? col(H.ratedCurrent)),
      ratedCurrent: safeNumber(col(H.ratedCurrent) ?? col(H.breakingCapacity)),
      kw: safeNumber(col(H.kw)),
      rPhase: extractMetaValue(col(H.r)),
      sPhase: extractMetaValue(col(H.s)),
      tPhase: extractMetaValue(col(H.t)),
      device: extractMetaValue(col(H.device)),
      breakerModel: extractMetaValue(col(H.model)),
      breakerParams: extractMetaValue(col(H.params)),
      remark,
      sourceRow: r + 1, // Excel 行号（1-based）
      cancelled: hasExcelCellStrikethrough(sheet[XLSX.utils.encode_cell({ r, c: colMap.get(H.device)! })]),
    });
  }

  if (rows.length === 0) {
    warnings.push('表头行下方未找到有效数据行');
  }

  const headers = new Map<number, string>();
  const columnValues = new Map<number, string[]>();
  if (selectCable) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      const read = (r: number) => getExcelCellString(sheet[XLSX.utils.encode_cell({ r, c })]);
      const header = read(headerRow);
      const values = rows.map(row => read(row.sourceRow - 1));
      if (header) headers.set(c, header);
      if (values.some(Boolean)) columnValues.set(c, values);
    }
  }
  return { sheet: { meta, rows, warnings }, sourceName: sheetName, headers, columnValues, remarkColumn };
}

/**
 * 解析电力负载表 Excel 文件
 * 每个 Sheet 对应一个 Power Panel
 */
async function readPowerLoad(file: File, selectCable: boolean) {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array', cellStyles: true, bookFiles: true });
  restoreImportedStrikethrough(workbook);
  if (selectCable) restoreBiff8Strikethrough(workbook, arrayBuffer);

  const sources: PowerCableSourceSheet[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const result = parseSheet(sheet, sheetName, selectCable);
    if (result) sources.push(result);
  }
  return { fileName: file.name, sources, parsedAt: Date.now() };
}

export async function parsePowerLoadFile(file: File): Promise<PowerCableImportResult> {
  const { sources, ...info } = await readPowerLoad(file, false);
  return { ...info, sheets: sources.map(source => source.sheet) };
}

export async function readPowerCableSource(file: File) {
  const result = await readPowerLoad(file, true);
  const [reference, ...others] = result.sources;
  if (!reference) return { ...result, columns: [], suggestedColumn: undefined };

  // Compare physical Excel column positions, regardless of each sheet's used range.
  for (const sheet of others) {
    for (const index of new Set([...reference.headers.keys(), ...sheet.headers.keys()])) {
      const expected = reference.headers.get(index) ?? '';
      const actual = sheet.headers.get(index) ?? '';
      if (normalizeHeader(expected) !== normalizeHeader(actual)) {
        const letter = XLSX.utils.encode_col(index);
        throw new Error(`盘柜表列结构不一致。工作表「${sheet.sourceName}」的 ${letter} 列为「${actual || '无表头'}」，工作表「${reference.sourceName}」的同列为「${expected || '无表头'}」。请统一所有盘柜的列名和顺序后重新导入。`);
      }
    }
  }

  const indices = new Set(reference.headers.keys());
  for (const { columnValues } of result.sources) {
    columnValues.forEach((_values, index) => indices.add(index));
  }
  const candidates = [...indices].sort((a, b) => a - b).map((index): {
    matches: number; specHeader: boolean; column: PowerCableSourceColumn;
  } => {
    const header = reference.headers.get(index) ?? '';
    const values = result.sources.flatMap(({ columnValues }) => columnValues.get(index) ?? []).filter(Boolean);
    const matches = values.filter(looksLikeCable);
    const examples = [...new Set(matches.length ? matches : values)].slice(0, 3);
    return { matches: matches.length, specHeader: cableHeader.test(header), column: {
      index, letter: XLSX.utils.encode_col(index), header, examples,
    } };
  });
  // Legacy workbooks can explicitly use remarks, but they are never recommended.
  const suggested = candidates.filter(({ column, matches, specHeader }) =>
    !remarkHeader.test(column.header) && (matches || specHeader))
    .sort((a, b) => Number(b.matches > 0) - Number(a.matches > 0) ||
      Number(b.specHeader) - Number(a.specHeader) || b.matches - a.matches)[0];
  return { ...result, columns: candidates.map(({ column }) => column), suggestedColumn: suggested?.column.index };
}

export type PowerCableSourceImport = Awaited<ReturnType<typeof readPowerCableSource>>;

export function applyPowerCableColumn(
  source: PowerCableSourceImport, index: number,
): PowerCableImportResult {
  const column = source.columns.find(item => item.index === index);
  if (!column) throw new Error('请选择工作簿的线型来源列。');
  const sheets = source.sources.map(({ sheet, columnValues, remarkColumn }) => ({
    ...sheet,
    rows: sheet.rows.map((row, i) => ({
      ...row,
      cableLineType: columnValues.get(index)?.[i] ?? '',
      outputRemark: remarkColumn !== undefined && index !== remarkColumn && !remarkHeader.test(column.header) ? row.remark : undefined,
    })),
  }));
  return { fileName: source.fileName, parsedAt: source.parsedAt, sheets,
    cableColumn: { letter: column.letter, header: column.header } };
}
