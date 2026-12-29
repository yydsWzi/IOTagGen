import * as XLSX from 'xlsx-js-style';
import { validateIOTypeAndAddress } from './IOTypeParser';
import { IO_DETAIL_COLUMNS as C, IO_WORKBOOK_TEMPLATE, isIODetailHeaderRow, validateIOWorkbookTemplate } from '../template/WorkbookTemplateContract';
import { getExcelCellString, hasExcelCellStrikethrough } from './ExcelCellUtils';
import { findEquipmentTypeConflicts, formatEquipmentTypeConflict } from './EquipmentTypeConsistency';
import { parseTerminalPosition } from './TerminalPosition';

export interface ImportedIODetail {
  sheetName: string;
  cabinetName: string;
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  ioAddress: string;
  tagName: string;
  description: string;
  equipmentType: string;
  equipmentId: string;
  remark: string;
  location: string;
  feature: string;
  device: string;
  row: number;
  cancelled: boolean;
  terminalBase: string;
  relayBase: string;
}

export function parseIODetails(workbook: XLSX.WorkBook) {
  let recognized = false;
  const allDetails: ImportedIODetail[] = [];
  const consistencySources: Array<{ equipmentId: string; equipmentType: string; sheet: string; row: number }> = [];
  const sheetNames: string[] = [];
  const terminalStationOffsets = new Map<string, Map<number, number>>();
  const validationErrors: string[] = [];

  // Parse all sheets (each sheet = one cabinet)
  for (const sheetName of workbook.SheetNames) {
    if (IO_WORKBOOK_TEMPLATE.fixedSheets.some(name => name === sheetName)) continue;
    const ws = workbook.Sheets[sheetName];
    if (!ws || !ws['!ref']) continue;

    // Skip non-IO detail sheets (like Config, Instructions, etc.)
    // IO detail sheets have typical IO addresses like I0.0, Q0.0, PIW0, etc.
    const range = XLSX.utils.decode_range(ws['!ref']);

    // Find header row (look for "IO Address" or similar in first few rows)
    let headerRow = -1;
    let tagNameCol = -1;
    let descCol = -1;
    let equipTypeCol = -1;
    let equipIdCol = -1;
    let locationCol = -1;
    let ioAddrCol = -1;
    let featureCol = -1;
    let deviceCol = -1;
    let ioTypeCol = -1;

    for (let r = range.s.r; r <= Math.min(range.s.r + 10, range.e.r); r++) {
      tagNameCol = descCol = equipTypeCol = equipIdCol = locationCol = ioAddrCol = featureCol = deviceCol = ioTypeCol = -1;
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        const val = cell?.v?.toString().toLowerCase().trim() || '';
        if (val === 'tagname-scada' || val === 'tagname') tagNameCol = c;
        if (val === 'description' || val === '设备注释') descCol = c;
        if (val === 'equipment' || val === 'equipment type' || val === '设备类型') equipTypeCol = c;
        if (val === 'equipment id' || val === '设备id' || val === '设备编号') equipIdCol = c;
        if (val === 'location' || val === '位置') locationCol = c;
        if (val === 'io' || val === 'io address' || val === 'io地址' || val === '点位地址') ioAddrCol = c;
        if (val === 'feature' || val === '功能') featureCol = c;
        if (val === 'device' || val === '设备') deviceCol = c;
        if (val === 'type' || val === 'io type' || val === 'io类型' || val === '类型') ioTypeCol = c;
      }
      if (tagNameCol >= 0 && ioAddrCol >= 0 && ioTypeCol >= 0) {
        headerRow = r;
        break;
      }
    }

    if (headerRow < 0) continue;
    recognized = true;

    // If specific columns not found, use fallback column indices based on IO table structure
    if (tagNameCol < 0) tagNameCol = C.tagName.index;
    if (descCol < 0) descCol = C.description.index;
    if (equipTypeCol < 0) equipTypeCol = C.equipment.index;
    if (equipIdCol < 0) equipIdCol = C.equipmentId.index;
    if (locationCol < 0) locationCol = C.location.index;
    if (ioAddrCol < 0) ioAddrCol = C.ioAddress.index;
    if (featureCol < 0) featureCol = C.feature.index;
    if (deviceCol < 0) deviceCol = C.device.index;
    if (ioTypeCol < 0) ioTypeCol = C.ioType.index;

    const detailsBeforeSheet = allDetails.length;
    const lastSlots = new Map<number, number>();

    // Parse data rows
    for (let r = headerRow + 1; r <= range.e.r; r++) {
      if (isIODetailHeaderRow(ws, r)) continue;
      const tagName = ws[XLSX.utils.encode_cell({ r, c: tagNameCol })];
      const tag = getExcelCellString(tagName);
      const cell = (c: number) => ws[XLSX.utils.encode_cell({ r, c })];
      // 空点、取消点和未参与拉线的模块也占用槽位，须在过滤设备前统计。
      const terminalBase = getExcelCellString(cell(C.panelWireNegative.index));
      const position = parseTerminalPosition(getExcelCellString(cell(C.stationSlot.index)))
        ?? parseTerminalPosition(terminalBase);
      if (position) {
        const { station, slot } = position;
        lastSlots.set(station, Math.max(lastSlots.get(station) ?? 0, slot));
      }
      const cancelled = [tagNameCol, descCol, equipTypeCol, equipIdCol].some(c => hasExcelCellStrikethrough(cell(c)));

      const ioAddr = ws[XLSX.utils.encode_cell({ r, c: ioAddrCol })];
      const ioTypeCell = ws[XLSX.utils.encode_cell({ r, c: ioTypeCol })];
      const desc = ws[XLSX.utils.encode_cell({ r, c: descCol })];
      const equipType = ws[XLSX.utils.encode_cell({ r, c: equipTypeCol })];
      const equipId = ws[XLSX.utils.encode_cell({ r, c: equipIdCol })];
      const loc = ws[XLSX.utils.encode_cell({ r, c: locationCol })];
      const feat = ws[XLSX.utils.encode_cell({ r, c: featureCol })];
      const dev = ws[XLSX.utils.encode_cell({ r, c: deviceCol })];

      if (!cancelled && getExcelCellString(equipType) && getExcelCellString(equipId)) {
        // Keep the type contract check independent from O-column occupancy.
        // A hand-edited row with Q/R data but an empty O cell is still a type conflict.
        consistencySources.push({
          equipmentId: getExcelCellString(equipId),
          equipmentType: getExcelCellString(equipType),
          sheet: sheetName,
          row: r + 1,
        });
      }
      if (!tag) continue;

      const ioTypeResult = validateIOTypeAndAddress(ioTypeCell?.v, ioAddr?.v);
      const ioType = ioTypeResult.ioType ?? (cancelled ? ioTypeResult.typeFromColumn : undefined);
      if (!ioType) {
        if (cancelled) continue;
        validationErrors.push(`${sheetName} 第 ${r + 1} 行：${ioTypeResult.error}`);
        continue;
      }

      allDetails.push({
        sheetName,
        cabinetName: sheetName,
        ioType,
        ioAddress: ioAddr?.v?.toString() || '',
        tagName: tag,
        description: desc?.v?.toString() || '',
        equipmentType: equipType?.v?.toString() || '',
        equipmentId: equipId?.v?.toString() || '',
        remark: getExcelCellString(cell(C.remark.index)),
        location: loc?.v?.toString() || '',
        feature: feat?.v?.toString() || '',
        device: dev?.v?.toString() || '',
        row: r + 1,
        cancelled,
        terminalBase,
        relayBase: getExcelCellString(cell(C.powerNo.index)),
      });
    }

    if (allDetails.length > detailsBeforeSheet) {
      sheetNames.push(sheetName);
      const offsets = new Map<number, number>();
      let offset = 0;
      for (const [station, lastSlot] of [...lastSlots].sort(([a], [b]) => a - b)) {
        offsets.set(station, offset);
        offset += lastSlot;
      }
      terminalStationOffsets.set(sheetName.replace(/_IO$/i, ''), offsets);
    }
  }

  if (validationErrors.length > 0) {
    const preview = validationErrors.slice(0, 20).join('\n');
    const remaining = validationErrors.length > 20
      ? `\n另有 ${validationErrors.length - 20} 条错误未显示。`
      : '';
    throw new Error(`L列 IO Type 与J列 IO Address 校验失败，请修改后重新导入：\n${preview}${remaining}`);
  }
  const equipmentTypeConflicts = findEquipmentTypeConflicts(consistencySources);
  if (equipmentTypeConflicts.length > 0) {
    const preview = equipmentTypeConflicts.slice(0, 20).map(formatEquipmentTypeConflict).join('\n');
    const remaining = equipmentTypeConflicts.length > 20
      ? `\n另有 ${equipmentTypeConflicts.length - 20} 个设备未显示。`
      : '';
    throw new Error(`IO详情表中同一 Equipment ID 归属于多个设备类型，无法继续导入：\n${preview}${remaining}`);
  }
  if (!recognized && validateIOWorkbookTemplate(workbook).length) {
    throw new Error('未找到 IO 详情表表头，请选择 IO-List Excel。');
  }
  return { details: allDetails, sheetNames, terminalStationOffsets };
}
