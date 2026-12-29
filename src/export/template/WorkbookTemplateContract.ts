import * as XLSX from 'xlsx-js-style';

export const STEP7_TAG_COLUMNS = {
  scada: { index: 0, name: 'SCADA-Tagname' },
  io: { index: 1, name: 'IO-LIST-Tagname' },
  plc: { indices: [2, 4], name: 'PLC-Tagname' },
} as const;

/** EQ 的内置表头使用下划线。联锁列存在时 PLC 标签和 DB 地址整体右移两列。 */
export function step7TagColumns(sheet: XLSX.WorkSheet, row: number) {
  const { scada, io, plc } = STEP7_TAG_COLUMNS;
  const matches = (column: number, name: string) =>
    String(sheet[XLSX.utils.encode_cell({ r: row, c: column })]?.v ?? '').trim().replace(/_/g, '-').toUpperCase() === name.toUpperCase();
  const positions = plc.indices.filter(column => matches(column, plc.name));
  if (!matches(io.index, io.name) || positions.length !== 1) return undefined;
  return {
    scadaColumn: matches(scada.index, scada.name) ? scada.index : undefined,
    tagColumn: io.index, structureColumn: positions[0], dbColumn: positions[0] + 1,
  };
}

export const POWER_LOAD_HEADERS = {
  name: 'NAME', poles: 'P', brand: 'BRAND', ratedCurrent: 'AT', breakingCapacity: 'IC/KA',
  kw: 'KW', r: 'R', s: 'S', t: 'T', device: '设备', model: '开关型号', params: '开关参数', remark: '备注',
} as const;

export const POWER_CABLE_COLUMNS = {
  SERIAL: 0, DEVICE: 1, WIRE_NO: 2, WIRE_TYPE: 3, START: 4, END: 5,
  COLOR: 6, TUBE_NO: 7, START_CONN: 8, END_CONN: 9, REMARK: 10,
} as const;
export const POWER_CABLE_HEADERS = [
  '序列', '设备名称', '线号', '线型', '起点', '终点', '颜色', '号码管', '起点接线', '终点接线', '备注',
] as const;

/**
 * IO workbook structure contract. Column indexes are zero-based to match SheetJS.
 * Importers and generators must use this definition instead of local numeric indexes.
 */
export const IO_WORKBOOK_TEMPLATE = {
  fixedSheets: ['表格说明', 'Config', 'IO点位统计'] as const,
  configColumns: {
    rowLabel: { index: 1, name: '行标签' },
    firstModule: { index: 2, name: '首个模块' },
  },
  configCommunicationRows: {
    ip: 'IP address',
    profibus: 'PROFIBUS station number',
    controlnet: 'ControlNet node number',
  },
  detailColumnCount: 27,
  detailColumns: {
    id: { index: 0, name: 'ID' },
    baseNo: { index: 1, name: 'Base No.' },
    slotNo: { index: 2, name: 'Slot No.' },
    pointNo: { index: 3, name: 'Pt No.' },
    powerWirePositive: { index: 4, name: 'power_wire_No+' },
    powerWireNegative: { index: 5, name: 'power_wire_No-' },
    panelWirePositive: { index: 6, name: 'PANL_Wire No+' },
    panelWireNegative: { index: 7, name: 'PANL_Wire No-' },
    stationSlot: { index: 8, name: 'STATION/SLOT' },
    ioAddress: { index: 9, name: 'IO' },
    powerNo: { index: 10, name: 'Power No.+' },
    ioType: { index: 11, name: 'TYPE' },
    feature: { index: 12, name: 'Feature' },
    device: { index: 13, name: 'Device' },
    tagName: { index: 14, name: 'TagName-SCADA' },
    description: { index: 15, name: 'Description' },
    equipment: { index: 16, name: 'Equipment' },
    equipmentId: { index: 17, name: 'Equipment ID' },
    location: { index: 18, name: 'Location' },
    remark: { index: 19, name: 'Remark' },
    tagNameLength: { index: 20, name: 'TagName length' },
    singleTestDate: { index: 21, name: 'Date' },
    singleTestConclusion: { index: 22, name: 'Conclusion' },
    singleTestRemark: { index: 23, name: 'Remark' },
    interlockTestDate: { index: 24, name: 'Date' },
    interlockTestConclusion: { index: 25, name: 'Conclusion' },
    interlockTestRemark: { index: 26, name: 'Remark' },
  },
} as const;

export const IO_DETAIL_HEADERS = Object.values(IO_WORKBOOK_TEMPLATE.detailColumns)
  .sort((a, b) => a.index - b.index)
  .map((column) => column.name);

export const IO_DETAIL_COLUMNS = IO_WORKBOOK_TEMPLATE.detailColumns;

export const SIGNAL_CABLE_COLUMNS = {
  sequence: 0, number: 1, equipment: 2, cable: 3, tag: 4, origin: 5,
  destination: 6, core: 7, marker: 8, originTerminal: 9, terminalNumber: 10, destinationTerminal: 11, remark: 12,
} as const;
export const DETECTOR_PANEL_TEMPLATE = {
  name: '侦测器面板详细表',
  headerRow: 0,
  headers: { panel: '侦测器面板/箱体', device: '设备名称' },
} as const;
export const SIGNAL_CABLE_HEADERS = [
  '序列', '拉线编号', '设备名称', '线型', 'IO LIST TAGNAME', '起点', '终点',
  '线缆颜色/编号', '号码管', '起点接线', '端子编号', '终点接线', '备注',
] as const;

export function normalizeCabinetName(name: string): string {
  return name.trim().toLocaleLowerCase().replace(/-/g, '_').replace(/_+/g, '_');
}

export function findDuplicateCabinetNames(
  configs: Array<{ cabinets: Array<{ name: string }> }>,
): string[] {
  const seen = new Map<string, string>();
  const duplicates = new Set<string>();
  configs.forEach((config) => config.cabinets.forEach((cabinet) => {
    const normalized = normalizeCabinetName(cabinet.name);
    if (!normalized) return;
    const existing = seen.get(normalized);
    if (existing) {
      duplicates.add(existing);
      duplicates.add(cabinet.name);
    } else {
      seen.set(normalized, cabinet.name);
    }
  }));
  return Array.from(duplicates);
}

function getCellText(sheet: XLSX.WorkSheet, row: number, column: number): string {
  const cell = sheet[XLSX.utils.encode_cell({ r: row, c: column })];
  return cell?.v == null ? '' : String(cell.v).trim();
}

export function isIODetailHeaderRow(sheet: XLSX.WorkSheet, row: number): boolean {
  return IO_DETAIL_HEADERS.every(
    (header, column) => getCellText(sheet, row, column) === header,
  );
}

function findDetailHeaderRow(sheet: XLSX.WorkSheet): number {
  if (!sheet['!ref']) return -1;
  const range = XLSX.utils.decode_range(sheet['!ref']);
  for (let row = range.s.r; row <= range.e.r; row++) {
    if (getCellText(sheet, row, 0) !== IO_DETAIL_HEADERS[0]) continue;
    if (isIODetailHeaderRow(sheet, row)) return row;
  }
  return -1;
}

/** Lightweight import guard. It intentionally rejects incompatible files instead of migrating them. */
export function validateIOWorkbookTemplate(workbook: XLSX.WorkBook): string[] {
  const errors: string[] = [];
  const fixedSheets = [...IO_WORKBOOK_TEMPLATE.fixedSheets];

  fixedSheets.forEach((sheetName, index) => {
    if (workbook.SheetNames[index] !== sheetName) {
      errors.push(`第 ${index + 1} 个工作表必须为“${sheetName}”`);
    }
  });

  const detailSheetNames = workbook.SheetNames.slice(fixedSheets.length);
  const seenNames = new Set<string>();
  detailSheetNames.forEach((sheetName) => {
    const normalizedName = normalizeCabinetName(sheetName.replace(/_io$/i, ''));
    if (!normalizedName || seenNames.has(normalizedName)) {
      errors.push(`盘柜工作表名称重复或为空：“${sheetName}”`);
    }
    seenNames.add(normalizedName);

    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.['!ref']) {
      errors.push(`盘柜工作表“${sheetName}”为空`);
      return;
    }
    const range = XLSX.utils.decode_range(sheet['!ref']);
    if (range.e.c + 1 !== IO_WORKBOOK_TEMPLATE.detailColumnCount) {
      errors.push(`盘柜工作表“${sheetName}”必须保持 A:AA 共 27 列`);
    }
    // A sheet with no modules contains only its title row and has no detail header.
    if (range.e.r > 0 && findDetailHeaderRow(sheet) === -1) {
      errors.push(`盘柜工作表“${sheetName}”的列名称或列顺序与预定义格式不一致`);
    }
  });

  return errors;
}
