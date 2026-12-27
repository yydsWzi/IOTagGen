/**
 * 电力拉线表导出工具
 *
 * 生成 Excel 工作簿，结构：
 * - Sheet 1: 表格说明（电力拉线表专用）
 * - Sheet 2: 综述（各盘柜信息汇总）
 * - Sheet 3+: 各盘柜拉线表（A:K 十一列，按芯数展开行并合并）
 */

import * as XLSX from 'xlsx-js-style';
import type { PowerPanelSheet, PowerLoadRow } from '../../types/powerCable';
import { getBreakerInfo, generatePullSheetLineType, parseCableType } from './CableTypeParser';
import type { BreakerType } from './CableTypeParser';
import { generatePowerCableTableInstructionsSheet } from '../sheets/PowerCableTableInstructions';
import { generatePowerCableOverviewSheet } from '../sheets/PowerCableOverview';
import { applyExcelCellStrikethrough, isExcelCellNonEmpty } from './ExcelCellUtils';
import { POWER_CABLE_COLUMNS as COL, POWER_CABLE_HEADERS } from '../template/WorkbookTemplateContract';

// ─── 常量 ─────────────────────────────────────────────────

const TOTAL_COLS = POWER_CABLE_HEADERS.length;

/** 列宽 */
const COL_WIDTHS = [
  { wch: 5 },   // A: 序列
  { wch: 36 },  // B: 设备名称
  { wch: 6 },   // C: 线号
  { wch: 22 },  // D: 线型
  { wch: 28 },  // E: 起点
  { wch: 34 },  // F: 终点
  { wch: 8 },   // G: 颜色
  { wch: 34 },  // H: 号码管
  { wch: 10 },  // I: 起点接线
  { wch: 34 },  // J: 终点接线
  { wch: 14 },  // K: 备注
];

// DCP 编号只是盘柜标识。只有独立的 DC 或 DC24V 标记才表示直流支路。
const POWER_PANEL_MARK = /(?:^|[^A-Z0-9])(?:(?:DCP|UMP|UDP)(?:-?\d+)?|(?:(?:UMP|UDP)\d+){2})(?![A-Z0-9])|盘柜|\bPANEL\b/i;
const DC_MARK = /(?:^|[^A-Z0-9])(?:DC(?:[\s-]*24[\s-]*V)?|24[\s-]*V[\s-]*DC)(?![A-Z0-9])/i;
const normalizePanelLabel = (name: string) => name.normalize('NFKC').trim().toUpperCase().replace(/[\s_-]+/g, '-');

function usesDcWiring(device: string, panelName: string): boolean {
  const normalized = normalizePanelLabel(device);
  const panelLabel = normalizePanelLabel(panelName);
  const hasPanelLabel = panelLabel !== '' && normalized.includes(panelLabel);
  return !(hasPanelLabel || POWER_PANEL_MARK.test(normalized)) || DC_MARK.test(normalized);
}

// ─── 样式 ─────────────────────────────────────────────────

const borderStyle = {
  top: { style: 'thin' as const, color: { rgb: 'FF000000' } },
  bottom: { style: 'thin' as const, color: { rgb: 'FF000000' } },
  left: { style: 'thin' as const, color: { rgb: 'FF000000' } },
  right: { style: 'thin' as const, color: { rgb: 'FF000000' } },
};

const titleStyle: Partial<XLSX.CellStyle> = {
  font: { name: 'Arial', sz: 20, bold: true, color: { rgb: 'FF0000FF' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: borderStyle,
};

const headerStyle: Partial<XLSX.CellStyle> = {
  font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFFFF' } },
  fill: { fgColor: { rgb: 'FF4A4A4A' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: borderStyle,
};

const dataStyle: Partial<XLSX.CellStyle> = {
  font: { name: 'Arial', sz: 10 },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: borderStyle,
};

/** 号码管/起点接线/终点接线单元格样式（左对齐） */
const leftAlignStyle: Partial<XLSX.CellStyle> = {
  font: { name: 'Arial', sz: 10 },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: borderStyle,
};

/** 线型单元格样式（启用自动换行） */
const wireTypeStyle: Partial<XLSX.CellStyle> = {
  font: { name: 'Arial', sz: 10 },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: borderStyle,
};

const remarkStyle: Partial<XLSX.CellStyle> = {
  ...dataStyle,
  alignment: { ...dataStyle.alignment, wrapText: true },
};

// ─── 底层工具函数 ─────────────────────────────────────────

/** 设置单元格 */
function setCell(ws: XLSX.WorkSheet, r: number, c: number, value: string | number, style: Partial<XLSX.CellStyle>, formula?: string) {
  const addr = XLSX.utils.encode_cell({ r, c });
  const cell: XLSX.CellObject = { v: value, t: typeof value === 'number' ? 'n' : 's', s: style as XLSX.CellStyle };
  // 没有缓存值的公式在不重算的预览中会显示为空白。
  if (formula) cell.f = formula.replace(/^=/, '');
  ws[addr] = cell;
}

/** 给合并区域内所有单元格补上边框 */
function fillMergeBorders(ws: XLSX.WorkSheet, r1: number, c1: number, r2: number, c2: number) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (!ws[addr]) {
        ws[addr] = { v: '', t: 's', s: { border: borderStyle } as XLSX.CellStyle };
      } else if (!ws[addr].s) {
        ws[addr].s = { border: borderStyle } as XLSX.CellStyle;
      } else if (!ws[addr].s!.border) {
        ws[addr].s!.border = borderStyle;
      }
    }
  }
}

// ─── Q01 自动补全 ──────────────────────────────────────────

/** 确保第一个空开为 Q01（盘柜自身总空开），若缺失则自动添加 */
function ensureQ01(rows: PowerLoadRow[]): PowerLoadRow[] {
  if (rows.length > 0 && rows[0].name === 'Q01') return rows;
  const q01Row: PowerLoadRow = {
    name: 'Q01',
    poles: null, brand: '', breakingCapacity: null, ratedCurrent: null, kw: null,
    rPhase: '', sPhase: '', tPhase: '',
    device: '盘柜总空开', breakerModel: '', breakerParams: '',
    remark: '',
    sourceRow: 0,
  };
  return [q01Row, ...rows];
}

// ─── 芯数计算 ──────────────────────────────────────────────

/**
 * 获取行对应的芯数（决定展开行数）
 *
 * 优先级：
 * 1. 空开P/RST正常匹配时 → 按空开类型（三相5芯/单相3芯）
 * 2. P/RST不匹配时 → 以线型解析芯数为准（忽略空开P数和R/S/T列）
 */
function getRowCoreCount(row: PowerLoadRow): number {
  const lineType = row.cableLineType ?? '';
  if (!row.poles && !lineType) return 1;
  const info = getBreakerInfo(row.poles, row.rPhase, row.sPhase, row.tPhase);

  // 空开类型正常时按空开类型
  if (info.breakerType === 'three-phase') return 5;
  if (info.breakerType === 'single-phase') return 3;

  // P/RST 不匹配或无法判断时，以线型为准
  if (lineType.trim()) {
    const parsed = parseCableType(lineType);
    if (parsed && parsed.totalCores > 0) {
      return parsed.totalCores;
    }
  }

  return 1;
}

// ─── 拉线行写入器 ──────────────────────────────────────────

/**
 * 拉线行数据（调用方提供每列的值）
 *
 * 使用方式：
 *   const writer = new CableRowWriter(ws, merges, startRow, coreCount, serialNumber);
 *   writer.write();
 */
class CableRowWriter {
  private ws: XLSX.WorkSheet;
  private merges: any[];
  /** 当前写入起始行（0-based） */
  private startRow: number;
  /** 需要展开的芯数行数 */
  private coreCount: number;
  /** 结束行 */
  private endRow: number;

  // 各列数据（由外部设置）
  serial: string | number;
  serialFormula = '';
  wireNoFormula = '';
  deviceName = '';
  wireNo = '';
  wireType = '';
  start = '';
  startFormula = '';
  end = '';
  endFormula = '';

  color = '';
  tubeNo = '';
  startConn = '';
  endConn = '';
  remark?: string;
  poles: number | null = null;
  singleCurrent = false;
  dcWiring = false;

  constructor(
    ws: XLSX.WorkSheet,
    merges: any[],
    startRow: number,
    coreCount: number,
    serial: string | number,
  ) {
    this.ws = ws;
    this.merges = merges;
    this.startRow = startRow;
    this.coreCount = coreCount;
    this.endRow = startRow + coreCount - 1;
    this.serial = serial;
  }

  private writeDeviceCell(c: number, value: string | number, style: Partial<XLSX.CellStyle>, formula?: string) {
    for (let r = this.startRow; r <= this.endRow; r++) {
      const address = XLSX.utils.encode_cell({ r, c });
      const cell = this.ws[address];
      if (cell?.f || isExcelCellNonEmpty(cell)) throw new Error(`电力拉线表单元格 ${address} 已有内容，无法导出。`);
    }
    if (this.coreCount > 1) this.merges.push({ s: { r: this.startRow, c }, e: { r: this.endRow, c } });
    setCell(this.ws, this.startRow, c, value, style, formula);
    if (this.coreCount > 1) fillMergeBorders(this.ws, this.startRow, c, this.endRow, c);
  }

  /**
   * 写入一行拉线数据到 Sheet
   * - A-F 列（序列/设备名称/线号/线型/起点/终点）按芯数展开合并
   * - G:J 列逐芯写入。源备注独立于线型时，K 列与设备名称使用相同的合并范围。
   *
   * @returns 写入后的下一行行号
   */
  write(): number {
    // -- A-F 列：合并写入（序列/设备名称/线号/线型/起点/终点） --
    const mergedCols: { c: number; value: string | number; wrap?: boolean; formula?: string }[] = [
      { c: COL.SERIAL, value: this.serial, formula: this.serialFormula },
      { c: COL.DEVICE, value: this.deviceName },
      { c: COL.WIRE_NO, value: this.wireNo, formula: this.wireNoFormula },
      { c: COL.WIRE_TYPE, value: this.wireType, wrap: true },
      { c: COL.START, value: this.start, formula: this.startFormula },
      { c: COL.END, value: this.end, formula: this.endFormula },
    ];

    for (const { c, value, wrap, formula } of mergedCols) {
      const cellValue = wrap && typeof value === 'string' ? value.replace(/\+/g, '+\n') : value;
      const cellStyle = wrap ? wireTypeStyle : dataStyle;
      this.writeDeviceCell(c, cellValue, cellStyle, formula);
    }
    if (this.remark !== undefined) this.writeDeviceCell(COL.REMARK, this.remark, remarkStyle);

    // -- G:J 按芯数逐行写入 --
    const isThreePhase = !this.dcWiring && this.coreCount === 5;
    const er = this.startRow + 1; // 起始行的 Excel 1-based 行号

    // 颜色文本
    const colors = isThreePhase
      ? ['红', '绿', '黄', '蓝', '黄绿']
      : ['红', '蓝', '黄绿'];

    // 号码管后缀
    const tubeSuffixes = isThreePhase
      ? [' A', ' B', ' C', ' N', ' PE']
      : [this.dcWiring ? ' P' : ' L', ' N', ' PE'];

    const breakerTerminalCount = isThreePhase ? (this.poles === 4 ? 4 : 3) : (this.poles === 2 ? 2 : 1);
    const getStartConn = (lineIdx: number) => {
      if (lineIdx < breakerTerminalCount) {
        const suffix = `:${(lineIdx + 1) * 2}`;
        return { value: this.start + suffix, formula: `$E${er}&"${suffix}"` };
      }
      const bus = breakerTerminalCount === (isThreePhase ? 3 : 1) && lineIdx === breakerTerminalCount ? 'N:' : 'PE:';
      const startCell = `E${er}`;
      const numberOffset = /^QU/i.test(this.start) ? 2 : 1;
      const breakerNumber = this.start.slice(numberOffset);
      const value = bus + (this.singleCurrent && !/^\d+$/.test(breakerNumber) ? this.start : Number(breakerNumber));
      const numberFormula = this.singleCurrent
        ? `IFERROR(VALUE(MID(${startCell},IF(UPPER(LEFT(${startCell},2))="QU",3,2),LEN(${startCell}))),${startCell})`
        : `VALUE(MID(${startCell},2,LEN(${startCell})-1))`;
      return { value, formula: `"${bus}"&${numberFormula}` };
    };

    for (let i = 0; i < this.coreCount; i++) {
      const r = this.startRow + i;
      if (this.singleCurrent && i >= tubeSuffixes.length) {
        setCell(this.ws, r, COL.COLOR, '', dataStyle);
        setCell(this.ws, r, COL.TUBE_NO, '', leftAlignStyle);
        setCell(this.ws, r, COL.START_CONN, '', leftAlignStyle);
        setCell(this.ws, r, COL.END_CONN, '', leftAlignStyle);
      } else {
        const startConn = getStartConn(i);
        const tubeSuffix = tubeSuffixes[i] || '';
        const endSuffix = i < (isThreePhase ? 4 : 2) ? ` X1:${i + 1}` : ' PE';
        setCell(this.ws, r, COL.COLOR, colors[i] || '', dataStyle);
        setCell(this.ws, r, COL.TUBE_NO, this.deviceName + tubeSuffix, leftAlignStyle, `$B${er}&"${tubeSuffix}"`);
        setCell(this.ws, r, COL.START_CONN, startConn.value, leftAlignStyle, startConn.formula);
        setCell(this.ws, r, COL.END_CONN, this.deviceName + endSuffix, leftAlignStyle, `$B${er}&"${endSuffix}"`);
      }
      if (this.remark === undefined) setCell(this.ws, r, COL.REMARK, '', dataStyle);
    }

    return this.endRow + 1;
  }

  /** 获取结束行号 */
  getEndRow(): number {
    return this.endRow;
  }
}

// ─── 单个 Panel 拉线表生成 ──────────────────────────────────

/** 为指定 Panel 生成拉线表 Sheet（A:K 十一列） */
function generateCableSheet(panel: PowerPanelSheet): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  const merges: any[] = [];

  // 确保有 Q01
  const singleCurrent = panel.meta.currentLayout === 'single-current';
  const rows = singleCurrent ? panel.rows : ensureQ01(panel.rows);

  // ─── Row 0: 合并标题 A1:K1 ──────────────────────────────
  const title = panel.meta.panelName || '电力拉线表';
  setCell(ws, 0, 0, title, titleStyle);
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: TOTAL_COLS - 1 } });
  fillMergeBorders(ws, 0, 0, 0, TOTAL_COLS - 1);

  // ─── Row 1: 表头 A2:K2 ──────────────────────────────────
  POWER_CABLE_HEADERS.forEach((h, c) => {
    setCell(ws, 1, c, h, headerStyle);
  });

  // ─── Row 2+: 数据行（按芯数展开） ───────────────────────
  let dataRow = 2; // 当前 Excel 行（0-based）
  let serialNum = 1;

  for (const row of rows) {
    // 跳过无设备名称的行（Q01 除外）
    if (row.name !== 'Q01' && !row.device) continue;

    // 预留点位（设备名称包含 SPARE）：保留行但线型留空
    const isSpare = row.device && /SPARE/i.test(row.device);

    // 获取线型（优先使用用户在输出预览中覆盖的线型）
    const sourceLineType = row.cableLineType ?? '';
    let lineType = '';
    if (!isSpare && sourceLineType.trim()) {
      if (row.outputLineTypeOverride) {
        lineType = row.outputLineTypeOverride;
      } else if (singleCurrent) {
        lineType = sourceLineType;
      } else {
        const info = getBreakerInfo(row.poles, row.rPhase, row.sPhase, row.tPhase);
        if (info.breakerType) {
          // 空开类型正常：走完整线型生成（含自动展开等）
          const result = generatePullSheetLineType(sourceLineType, info.breakerType, row.poles);
          lineType = result.lineType;
        } else {
          // P/RST 不匹配：以线型为准，从线型芯数推断空开类型
          const parsed = parseCableType(sourceLineType);
          if (parsed && parsed.totalCores >= 4) {
            // 4芯及以上视为三相
            const result = generatePullSheetLineType(sourceLineType, 'three-phase', row.poles);
            lineType = result.lineType;
          } else if (parsed && parsed.totalCores > 0) {
            // 1-3芯视为单相
            const result = generatePullSheetLineType(sourceLineType, 'single-phase', row.poles);
            lineType = result.lineType;
          } else {
            lineType = sourceLineType;
          }
        }
      }
    }
    // 单电流表没有 S/T 列。线型缺失时（含 SPARE）按 P 数展开。
    const cableCores = singleCurrent ? parseCableType(lineType)?.totalCores : undefined;
    const coreCount = !singleCurrent ? getRowCoreCount(row)
      : cableCores || getBreakerInfo(row.poles, '', '', '').expectedCores || 1;

    // 生成序列号公式：=MAX($A$2:A{prevRow})+1（引用到前一个数据块末尾，Excel 1-based 行号）
    const prevExcelRow = dataRow; // 前一行的 0-based 行号 = Excel 行号
    const serialFormula = `MAX($A$2:A${prevExcelRow})+1`;
    // 线号公式：="P"&TEXT(A{currentRow},"000")（引用同行序列列，Excel 1-based 行号）
    const currentExcelRow = dataRow + 1; // 当前数据行起始的 Excel 1-based 行号
    const wireNoFormula = `"P"&TEXT(A${currentExcelRow},"000")`;

    // 使用 CableRowWriter 写入每一行
    const writer = new CableRowWriter(ws, merges, dataRow, coreCount, serialNum);
    writer.deviceName = row.device || '';
    writer.wireType = lineType;
    writer.serialFormula = serialFormula;
    writer.wireNo = `P${String(serialNum).padStart(3, '0')}`;
    writer.wireNoFormula = wireNoFormula;
    writer.start = singleCurrent ? row.name : `Q${String(serialNum).padStart(2, '0')}`;
    if (!singleCurrent) writer.startFormula = `"Q"&TEXT(A${currentExcelRow},"00")`;
    writer.end = writer.deviceName;
    writer.endFormula = `=$B${currentExcelRow}`;
    writer.poles = row.poles;
    writer.remark = row.outputRemark;
    writer.singleCurrent = singleCurrent;
    writer.dcWiring = singleCurrent && usesDcWiring(writer.deviceName, panel.meta.panelName);
    const deviceStartRow = dataRow;
    dataRow = writer.write();
    if (row.cancelled) {
      for (let r = deviceStartRow; r < dataRow; r++) {
        for (let c = 0; c < TOTAL_COLS; c++) {
          const cellRef = XLSX.utils.encode_cell({ r, c });
          const cell = ws[cellRef] || { v: '', t: 's' as const };
          applyExcelCellStrikethrough(cell);
          ws[cellRef] = cell;
        }
      }
    }
    serialNum++;
  }

  // 确保 dataRow 至少在表头之后
  const finalRow = Math.max(dataRow, 3);

  ws['!merges'] = merges;
  ws['!cols'] = COL_WIDTHS;
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: finalRow - 1, c: TOTAL_COLS - 1 } });
  ws['!rows'] = [{ hpt: 36 }]; // 标题行高度

  return ws;
}

// ─── 工作簿生成 ────────────────────────────────────────────

/**
 * 生成电力拉线表工作簿
 * @param panels 解析后的各 Panel 数据
 * @returns xlsx-js-style WorkBook
 */
export function generatePowerCableWorkbook(panels: PowerPanelSheet[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // Sheet 1: 表格说明（电力拉线表专用）
  const instructionsSheet = generatePowerCableTableInstructionsSheet();
  XLSX.utils.book_append_sheet(wb, instructionsSheet, '表格说明');

  // Sheet 2: 综述
  const overviewSheet = generatePowerCableOverviewSheet(panels);
  XLSX.utils.book_append_sheet(wb, overviewSheet, '综述');

  // Sheet 3+: 各盘柜拉线表
  const sheetNames = allocatePowerCableSheetNames(panels);
  for (const panel of panels) {
    const sheet = generateCableSheet(panel);
    const sheetName = sheetNames.get(panel) ?? '电力拉线表';
    XLSX.utils.book_append_sheet(wb, sheet, sheetName);
  }

  return wb;
}

/** 盘柜名称是用户数据，须避开 Excel 非法字符、固定页面和截断/大小写造成的重名。 */
export function allocatePowerCableSheetNames(panels: PowerPanelSheet[]): Map<PowerPanelSheet, string> {
  const used = new Set(['表格说明'.toLocaleLowerCase(), '综述'.toLocaleLowerCase()]);
  const result = new Map<PowerPanelSheet, string>();
  for (const [index, panel] of panels.entries()) {
    const original = panel.meta.panelName || `Sheet${index + 1}`;
    const base = original.replace(/[:\\/?*\[\]\u0000-\u001f]/g, '_').replace(/^'+|'+$/g, '').trim() || `Sheet${index + 1}`;
    let suffix = 1;
    let candidate = '';
    do {
      const tail = suffix === 1 ? '' : `_${suffix}`;
      candidate = `${base.slice(0, 31 - tail.length)}${tail}`;
      suffix += 1;
    } while (used.has(candidate.toLocaleLowerCase()));
    used.add(candidate.toLocaleLowerCase());
    result.set(panel, candidate);
  }
  return result;
}

/**
 * 导出电力拉线表到文件
 */
export function exportPowerCableWorkbook(panels: PowerPanelSheet[], fileName?: string): void {
  const wb = generatePowerCableWorkbook(panels);
  const ts = new Date().toISOString().replace(/[:.]/g, '').slice(0, 15);
  const defaultName = fileName || `电力拉线表_${ts}.xlsx`;
  if (!wb.SheetNames.length) throw new Error('未能生成任何工作表。');
  XLSX.writeFile(wb, defaultName);
}

/**
 * 导出 CableRowWriter 供外部使用（后续规则完善时可直接调用）
 */
export { CableRowWriter, COL, TOTAL_COLS, borderStyle, dataStyle, headerStyle, titleStyle, setCell, fillMergeBorders };
