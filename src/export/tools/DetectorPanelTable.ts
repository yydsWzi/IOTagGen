import * as XLSX from 'xlsx-js-style';
import { DETECTOR_PANEL_TEMPLATE as T } from '../template/WorkbookTemplateContract';
import { getExcelCellString, hasExcelCellStrikethrough, restoreImportedStrikethrough } from './ExcelCellUtils';

export const detectorPanelKey = (id: string) => id.trim().replace(/\s+/g, '').replace(/-/g, '_').toUpperCase();
export const detectorCrackerId = (id: string) => id + '_TC';

export interface DetectorPanelTable {
  sheet: XLSX.WorkSheet;
  columns: { panel: number; device: number };
  lastRow: number;
  cancelledRows: number[];
  destinations: Map<string, string>;
  crackers: Set<string>;
}

function findHeaderColumns(sheet: XLSX.WorkSheet | undefined) {
  const columns = { panel: [] as number[], device: [] as number[] };
  if (!sheet?.['!ref']) return columns;
  const range = XLSX.utils.decode_range(sheet['!ref']);
  for (let c = range.s.c; c <= range.e.c; c++) {
    const header = getExcelCellString(sheet[XLSX.utils.encode_cell({ r: T.headerRow, c })]).normalize('NFKC').replace(/\s+/g, '');
    if (header === T.headers.panel) columns.panel.push(c);
    if (header === T.headers.device) columns.device.push(c);
  }
  return columns;
}

export function readDetectorPanelTable(data: ArrayBuffer): DetectorPanelTable {
  const workbook = XLSX.read(data, { type: 'array', cellStyles: true, bookFiles: true, sheetStubs: true });
  restoreImportedStrikethrough(workbook);
  const headerNames = `「${T.headers.panel}」和「${T.headers.device}」`;
  const sheets = workbook.SheetNames.includes(T.name) ? [T.name] : workbook.SheetNames;
  const candidates = sheets.map(name => ({ name, headers: findHeaderColumns(workbook.Sheets[name]) }));
  const matching = candidates.filter(({ headers }) => headers.panel.length && headers.device.length);
  if (matching.length > 1) throw new Error(`多张工作表的首行包含${headerNames}，请将要导入的工作表命名为「${T.name}」。`);
  const selected = matching[0] ?? (candidates.length === 1 ? candidates[0] : undefined);
  if (!selected) throw new Error(`找不到面板工作表，请确保同一张工作表的首行包含${headerNames}。`);
  for (const field of ['panel', 'device'] as const) {
    const found = selected.headers[field];
    if (!found.length) throw new Error(`工作表「${selected.name}」首行缺少「${T.headers[field]}」表头。`);
    if (found.length > 1) throw new Error(`工作表「${selected.name}」首行的「${T.headers[field]}」表头重复（${found.map(XLSX.utils.encode_col).join('、')} 列）。`);
  }
  const columns = { panel: selected.headers.panel[0], device: selected.headers.device[0] };
  const source = workbook.Sheets[selected.name];
  if (!source['!ref']) throw new Error('侦测器面板详细表没有设备记录。');
  const destinations = new Map<string, string>();
  const crackers = new Set<string>();
  let panel = '';
  const cancelledRows: number[] = [];
  const range = XLSX.utils.decode_range(source['!ref']);
  const sheet: XLSX.WorkSheet = { ...source };
  for (let r = T.headerRow + 1; r <= range.e.r; r++) {
    const equipment = source[XLSX.utils.encode_cell({ r, c: columns.device })];
    const deviceName = getExcelCellString(equipment);
    panel = getExcelCellString(source[XLSX.utils.encode_cell({ r, c: columns.panel })]) || panel;
    const key = detectorPanelKey(deviceName);
    if (!key) continue;
    if (hasExcelCellStrikethrough(equipment)) {
      cancelledRows.push(r + 1);
      continue;
    }
    if (!panel) throw new Error(`面板详细表第 ${r + 1} 行的设备没有面板/箱体。`);
    if (destinations.has(key) && destinations.get(key) !== panel) {
      throw new Error(`面板详细表第 ${r + 1} 行的设备「${deviceName}」对应多个面板/箱体。`);
    }
    destinations.set(key, panel);
    if (key.includes('裂解器')) crackers.add(key.replace(/_?裂解器.*$/, ''));
  }
  if (!destinations.size) throw new Error('侦测器面板详细表没有有效设备记录。');
  for (const [key, cell] of Object.entries(source)) {
    if (!key.startsWith('!') && cell.t === 'z' && cell.s) {
      // The writer skips blank stubs, including borders inside merged blocks.
      sheet[key] = { ...cell, t: 's', v: '' };
    }
  }
  return { sheet, columns, lastRow: range.e.r + 1, cancelledRows, destinations, crackers };
}

function normalizeKeyFormula(id: string) {
  return `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(UPPER(${id}),"-","_")," ",""),CHAR(9),""),CHAR(10),""),CHAR(13),"")`;
}

export function detectorDestinationFormula(equipment: string, panel: DetectorPanelTable) {
  const id = `IF(RIGHT(${equipment},3)="_TC",LEFT(${equipment},LEN(${equipment})-3),${equipment})`;
  const key = normalizeKeyFormula(id);
  const sheet = `'${T.name}'!`;
  const range = (column: number) => {
    const letter = XLSX.utils.encode_col(column);
    return `${sheet}$${letter}$${T.headerRow + 2}:$${letter}$${panel.lastRow}`;
  };
  const devices = range(panel.columns.device);
  const panels = range(panel.columns.panel);
  const allowedRows = panel.cancelledRows.map(row => `*(ROW(${devices})<>${row})`).join('');
  const match = `MATCH(1,INDEX((${normalizeKeyFormula(devices)}=${key})${allowedRows}*1,0),0)`;
  const precedingPanels = `${panels.split(':')[0]}:INDEX(${panels},${match})`;
  return `IFERROR(LOOKUP(2,1/(LEN(TRIM(${precedingPanels}))>0),${precedingPanels}),"未找到")`;
}

function normalizePanelReference(formula: string) {
  // Excel can remove optional quotes around this worksheet name when saving.
  return formula.replace(/"(?:[^"]|"")*"|'侦测器面板详细表'!/g,
    token => token.startsWith('"') ? token : `${T.name}!`);
}

export function isDefaultDetectorDestinationFormula(formula: string, equipment: string, panel: DetectorPanelTable) {
  const normalized = normalizePanelReference(formula);
  if (normalized === normalizePanelReference(detectorDestinationFormula(equipment, panel))) return true;
  const id = `IF(RIGHT(${equipment},3)="_TC",LEFT(${equipment},LEN(${equipment})-3),${equipment})`;
  const sheet = `${T.name}!`;
  const columns = formula.match(/\$([A-Z]+):\$\1/g);
  if (columns?.length !== 2) return false;
  const [destination, lookup] = columns;
  return normalized === `IFERROR(INDEX(${sheet}${destination},MATCH(${normalizeKeyFormula(id)},${sheet}${lookup},0)),"未找到")`;
}
