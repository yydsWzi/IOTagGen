/**
 * 电力负载表解析工具
 *
 * 解析电力负载表 Excel，每个 Sheet 对应一个 Power Panel
 */

import * as XLSX from 'xlsx-js-style';
import type { PowerCableImportResult, PowerPanelSheet, PowerPanelMeta, PowerLoadRow } from '../../types/powerCable';
import { hasExcelCellStrikethrough, restoreImportedStrikethrough } from './ExcelCellUtils';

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

/** 合并标签单元格后，元信息值可能位于跨列合并区域之外；向右找首个非空值。 */
function getNextRowValue(sheet: XLSX.WorkSheet, r: number, c: number, endColumn: number): string {
  for (let column = c + 1; column <= endColumn; column += 1) {
    const value = extractMetaValue(getCellValue(sheet, r, column));
    if (value) return value;
  }
  return '';
}

/** 解析单个 Sheet */
function parseSheet(sheet: XLSX.WorkSheet, sheetName: string): PowerPanelSheet {
  const warnings: string[] = [];
  const ref = sheet['!ref'];
  if (!ref) {
    return { meta: { title: '', panelName: sheetName, powerType: '', location: '' }, rows: [], warnings: ['Sheet 为空'] };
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
        if (value) rowColumns.set(value, c);
      }
      // 汇总表可能也有 Name 列，但不是设备负载明细；用负载表特征列组合识别。
      const requiredHeaders = ['Name', 'P', 'BRAND', 'AT', 'IC/KA', 'KW', 'R', 'S', 'T', '设备'];
      if (requiredHeaders.every((header) => rowColumns.has(header))) {
        headerRow = r;
        rowColumns.forEach((column, header) => colMap.set(header, column));
        break;
      }
    }
  }

  if (headerRow === -1) {
    warnings.push('未找到标准负载明细表头（需要 Name、P、BRAND、AT、IC/KA、KW、R、S、T、设备列）；该 Sheet 可能是汇总页');
    return { meta, rows: [], warnings };
  }

  // 从表头下一行开始解析数据
  const rows: PowerLoadRow[] = [];
  for (let r = headerRow + 1; r <= range.e.r; r++) {
    const nameVal = extractMetaValue(getCellValue(sheet, r, colMap.get('Name') ?? range.s.c));
    // 跳过空行
    if (!nameVal && !extractMetaValue(getCellValue(sheet, r, colMap.get('设备') ?? range.s.c + 9))) {
      continue;
    }

    const col = (key: string) => {
      const column = colMap.get(key);
      return column === undefined ? undefined : getCellValue(sheet, r, column);
    };

    rows.push({
      name: nameVal,
      poles: safeNumber(col('P')),
      brand: extractMetaValue(col('BRAND')),
      breakingCapacity: safeNumber(col('IC/KA') ?? col('AT')),
      ratedCurrent: safeNumber(col('AT') ?? col('IC/KA')),
      kw: safeNumber(col('KW')),
      rPhase: extractMetaValue(col('R')),
      sPhase: extractMetaValue(col('S')),
      tPhase: extractMetaValue(col('T')),
      device: extractMetaValue(col('设备')),
      breakerModel: extractMetaValue(col('开关型号')),
      breakerParams: extractMetaValue(col('开关参数')),
      remark: extractMetaValue(col('备注')),
      sourceRow: r + 1, // Excel 行号（1-based）
      cancelled: hasExcelCellStrikethrough(sheet[XLSX.utils.encode_cell({ r, c: colMap.get('设备') ?? range.s.c + 9 })]),
    });
  }

  if (rows.length === 0) {
    warnings.push('表头行下方未找到有效数据行');
  }

  return { meta, rows, warnings };
}

/**
 * 解析电力负载表 Excel 文件
 * 每个 Sheet 对应一个 Power Panel
 */
export async function parsePowerLoadFile(file: File): Promise<PowerCableImportResult> {
 const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array', cellStyles: true, bookFiles: true });
  restoreImportedStrikethrough(workbook);

  const sheets: PowerPanelSheet[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const result = parseSheet(sheet, sheetName);
    // 汇总/概览 Sheet 的布局与负载明细不同，只保留真正含 Name 表头的盘柜。
    if (result.rows.length > 0 || !result.warnings.some((warning) => warning.includes('未找到标准负载明细表头'))) {
      sheets.push(result);
    }
  }

  return {
    fileName: file.name,
    sheets,
    parsedAt: Date.now(),
  };
}
