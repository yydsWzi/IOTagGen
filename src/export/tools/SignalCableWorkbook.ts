import * as XLSX from 'xlsx-js-style';
import JSZip from 'jszip';
import type { TerminalNumberLookup } from '../../components/signalCable/terminalMapping';
import { DETECTOR_PANEL_TEMPLATE, SIGNAL_CABLE_COLUMNS as C, SIGNAL_CABLE_HEADERS as HEADERS } from '../template/WorkbookTemplateContract';
import { detectorDestinationFormula, isDefaultDetectorDestinationFormula, type DetectorPanelTable } from './DetectorPanelTable';
import { getExcelCellString, restoreImportedStrikethrough } from './ExcelCellUtils';
import type { SignalCableDevice } from './SignalCablePlan';
import { formatSignalCable } from './SignalCableSizing';

export function getSignalCableFilename(sourceFilename: string, now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('');
  const time = pad(now.getHours()) + pad(now.getMinutes());
  const timestamp = date + '_' + time;
  const stem = sourceFilename.replace(/\.(?:xlsx|xlsm|xlsb|xls)$/i, '');
  const tableName = /(^|[^A-Za-z0-9])IO[-_ ]+List(?=$|[^A-Za-z0-9])/i;
  const oldTimestamp = /([_ -])\d{8}_\d{4}$/;
  if (!tableName.test(stem)) {
    return stem.replace(oldTimestamp, '') + '-CONTROL_CABLE_LIST_' + timestamp + '.xlsx';
  }
  const cableStem = stem.replace(tableName, '$1CONTROL_CABLE_LIST');
  return (oldTimestamp.test(cableStem) ? cableStem.replace(oldTimestamp, '$1' + timestamp)
    : cableStem + '_' + timestamp) + '.xlsx';
}

const firstDataRow = 2;
const titleMerge = { s: { r: 0, c: 0 }, e: { r: 0, c: HEADERS.length - 1 } };
const widths = [4, 7, 32, 12, 35, 28, 30, 10, 36, 12, 12, 10, 16];
const centeredColumns = new Set<number>([C.sequence, C.number, C.cable, C.core, C.terminalNumber, C.remark]);
const previousHeaders = HEADERS.filter((_, column) => column !== C.terminalNumber);
const oldColumn = (column: number) => column > C.terminalNumber ? column - 1 : column;
const currentColumn = (column: number) => column >= C.terminalNumber ? column + 1 : column;
const cableTitleMarker = ' 信号拉线';
const cableFontSize = 8;
const address = (r: number, c: number) => XLSX.utils.encode_cell({ r, c });
const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
const remarkLineBreak = `&${quote('\n')}&`;
const ref = (column: number, row: number) => address(row, column);
const terminalFormula = (row: number, terminal: string, other: string) => {
  const suffixLength = /[+-]$/.test(terminal) ? 1 : terminal.length - terminal.lastIndexOf(':') - 1;
  const cell = ref(C.originTerminal, row);
  return `LEFT(${cell},LEN(${cell})-${suffixLength})&${quote(other.slice(terminal.length - suffixLength))}`;
};
const border = { style: 'thin', color: { rgb: 'BCC9D7' } };
const bodyStyle = { font: { name: 'Arial', sz: 10 }, alignment: { vertical: 'center', wrapText: true },
  border: { left: border, right: border, top: border, bottom: border } };
const cableStyle = {
  ...bodyStyle,
  font: { ...bodyStyle.font, sz: cableFontSize },
  alignment: { ...bodyStyle.alignment, wrapText: false },
};
const withCableFont = (style: typeof bodyStyle, sz = cableFontSize) => ({
  ...style, font: { ...style.font, sz }, alignment: { ...style.alignment, wrapText: false },
});
const centerCell = (style = cableStyle, wrapText = false) => ({
  ...style, alignment: { ...style.alignment, horizontal: 'center', vertical: 'center', wrapText },
});
const remarkStyle = centerCell(cableStyle, true);
const deviceColumns = [C.equipment, C.origin, C.destination];
const cableColumns = [C.sequence, C.number, C.cable];
const mergedColumns = [...deviceColumns, ...cableColumns];

const sheetName = (name: string) => name.replace(/[\\/?*\[\]:]/g, '_').slice(0, 31) || '信号拉线表';
const sampleGroups: Record<string, string> = {
  LAU: 'LAU', TEST: 'LAU',
  DET: 'DET',
  VDB: '阀箱/盘面', VDP: '阀箱/盘面', VMB: '阀箱/盘面', VMP: '阀箱/盘面',
  VG: 'VG/Heater', HEATER: 'VG/Heater',
  POWER: 'Alarm', ALARM: 'Alarm',
  CO2: '其他设备', ECO2: '其他设备', SCR: '其他设备',
  EEF: 'EEF_PAS_ACS', FAN: 'EEF_PAS_ACS', PAS: 'EEF_PAS_ACS', PA: 'EEF_PAS_ACS', ACS: 'EEF_PAS_ACS',
  PT: 'PT/FM', FM: 'PT/FM',
};
export const signalSampleGroup = (type: string) => Object.prototype.hasOwnProperty.call(sampleGroups, type.toUpperCase())
  ? sampleGroups[type.toUpperCase()] : type;
const sampleKey = ({ type, presetName, remarkKey }: SignalCableDevice) => JSON.stringify([type, presetName, remarkKey]);
const byType = (devices: SignalCableDevice[]) => {
  const samples = new Map<string, SignalCableDevice>();
  for (const device of devices) {
    const key = sampleKey(device);
    if ((samples.get(key)?.cores.length ?? 0) < device.cores.length) samples.set(key, device);
  }
  return samples;
};

function createSheet(title: string, revised?: XLSX.WorkSheet, previousLayout = false): XLSX.WorkSheet {
  const sheet = XLSX.utils.aoa_to_sheet([[title], [...HEADERS]]);
  sheet['!merges'] = [titleMerge];
  const revisedColumn = (column: number) => previousLayout ? oldColumn(column) : column;
  sheet['!cols'] = widths.map((wch, column) => {
    const { width: _width, wpx: _wpx, ...options } = column === C.terminalNumber ? {} : revised?.['!cols']?.[revisedColumn(column)] ?? {};
    return { ...options, wch };
  });
  sheet['!rows'] = [{ hpt: 40 }, revised?.['!rows']?.[1] ?? { hpt: 22 }];
  for (let row = 0; row < firstDataRow; row += 1) {
    for (let col = 0; col < HEADERS.length; col += 1) {
      const key = address(row, col);
      sheet[key] ??= { t: 's', v: '' };
      const revisedStyle = col === C.terminalNumber ? undefined : revised?.[address(row, revisedColumn(col))]?.s;
      sheet[key].s = withCableFont(revisedStyle ?? {
        ...cableStyle, font: { ...cableStyle.font, bold: true, color: { rgb: 'FFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: row === 0 ? '213349' : '355675' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: false },
      }, row === 0 && col === 0 ? 26 : cableFontSize);
    }
  }
  return sheet;
}

function cableNumberFormula(sequence: string, cabinet: string, fromTitle: boolean) {
  // Include a leading space so a cabinet name consisting only of digits still has a boundary.
  const name = fromTitle ? `" "&LEFT($A$1,FIND(${quote(cableTitleMarker)},$A$1)-1)` : `" "&${cabinet}`;
  const positions = `ROW($A$1:INDEX($A:$A,LEN(${name})))`;
  const suffix = `LOOKUP(2,1/ISERROR(FIND(MID(${name},${positions},1),"0123456789")),MID(${name},${positions}+1,LEN(${name})))`;
  return `IF(LEN(${suffix})=1,"0","")&${suffix}&"R"&TEXT(${sequence},"000")`;
}

function createInstructionsSheet(): XLSX.WorkSheet {
  const notes = [
    ['信号拉线表 · 表格说明'],
    ['项目', '说明'],
    ['工作表', '盘柜工作表按盘柜划分。请先确认盘柜，再按设备名称或 IO LIST TAGNAME 查找对应线缆。'],
    ['拉线编号（A/B）', 'A 列为盘柜内序列。B 列由盘柜末尾序号、R 和三位序列拼接，例如 03R001。多拼线逐根编号。'],
    ['线型与芯号（D/H）', 'KVVR 为非屏蔽线，KVVRP 为屏蔽线。规格中的 2*1mm² 表示两芯、每芯 1 mm²。各根电缆的芯号独立编号。'],
    ['点位与号码管（E/I）', 'E 列标识 IO 点位。同一根电缆上连续的同一点位可合并显示。I 列为号码管标识，按对应芯线逐行核对。'],
    ['起点与终点（F/G）', 'F 列为盘柜，G 列为设备侧。结合 J、L 列确认每根芯线两端的实际接线位置。'],
    ['端子接线（J/K/L）', 'J 列为盘柜侧接线，K 列按 IO 端子对照表填写 TB 编号。DO 直连继电器底座或无匹配时留空。L 列为设备侧接线，空白时按设备接线图核实。'],
    ['柜内接线（M）', '备注可能列出柜内短接、公共端及报警灯供电要求。接线前请与盘柜图核对端子和继电器触点编号。'],
    ['复核与修订', '结合项目 IO-List、盘柜图和设备接线图，核对线型、芯号、号码管及两端接线。修订时保留 B、E、G、I 列和备注中的公式。'],
  ];
  const sheet = XLSX.utils.aoa_to_sheet([]);
  // Preserve the line-number diagram from the signal cable reference workbook.
  XLSX.utils.sheet_add_aoa(sheet, [
    ['线号说明'],
    [0, 1, 'R', 0, 0, 1],
    ['RIO盘编号', null, 'PLC RIO', '线缆编号'],
    [],
    ['注:', 'RIO盘编号:01~99'],
    [null, '带CPU的PLC盘编号为:00'],
    [null, 'RIO盘的编号为每个RIO盘的后缀编号'],
    [],
    [null, '线缆编号:'],
    [null, '线缆在RIO盘内编写的序号，便于线缆核对'],
  ], { origin: 'B2' });
  sheet['!merges'] = ['B2:G2', 'B4:C4', 'E4:G4', 'C6:G6', 'C7:G7', 'C8:G8', 'C10:G10', 'C11:G11', 'C13:G13']
    .map(XLSX.utils.decode_range);
  sheet['!cols'] = Array.from({ length: 13 }, (_, column) => ({ width: column >= 1 && column <= 6 ? 10 : 9 }));
  sheet['!rows'] = Array.from({ length: 14 }, () => ({ hpt: 14 }));
  const rule = { style: 'thin', color: { rgb: '000000' } };
  for (let row = 1; row <= 10; row++) {
    for (let col = 1; col <= 6; col++) {
      const key = address(row, col);
      if (row > 3 && !sheet[key]) continue;
      sheet[key] ??= { t: 's', v: '' };
      sheet[key].s = {
        font: { name: '宋体', sz: 11 },
        alignment: { horizontal: row <= 3 ? 'center' : 'left', vertical: row <= 5 ? 'center' : 'top' },
        ...(row <= 3 ? { border: { top: rule, bottom: rule,
          ...(row < 3 || col <= 4 ? { left: rule } : {}),
          ...(row < 3 || col <= 3 || col === 6 ? { right: rule } : {}),
        } } : {}),
      };
    }
  }
  const notesStart = 15;
  notes.forEach((values, row) => {
    const target = notesStart + row;
    sheet['!rows']![target] = { hpt: row === 0 ? 30 : row === 1 ? 22 : 34 };
    sheet['!merges']!.push(XLSX.utils.decode_range(row === 0 ? `B${target + 1}:M${target + 1}`
      : `B${target + 1}:D${target + 1}`), ...(row === 0 ? [] : [XLSX.utils.decode_range(`E${target + 1}:M${target + 1}`)]));
    for (let column = 0; column < 2; column++) {
      const key = address(target, column === 0 ? 1 : 4);
      if (row === 0 && column === 1) continue;
      sheet[key] = { t: 's', v: values[column] };
      sheet[key].s = {
        ...bodyStyle,
        font: { ...bodyStyle.font, sz: row === 0 ? 14 : 10, bold: row < 2 || column === 0,
          color: { rgb: row < 2 ? 'FFFFFF' : '213349' } },
        fill: { patternType: 'solid', fgColor: { rgb: row === 0 ? '213349' : row === 1 ? '355675'
          : column === 0 ? 'EEF3F8' : 'FFFFFF' } },
        alignment: { ...bodyStyle.alignment, horizontal: row < 2 ? 'center' : 'left', indent: row < 2 ? 0 : 1 },
      };
    }
  });
  sheet['!ref'] = `B2:M${notesStart + notes.length}`;
  return sheet;
}

function appendDevice(sheet: XLSX.WorkSheet, device: SignalCableDevice, start: number, sequence: number,
  panel?: DetectorPanelTable, fromTitle = true, terminalNumber?: TerminalNumberLookup) {
  const merge = (column: number, from: number, to: number) => {
    if (from < to) sheet['!merges']!.push({ s: { r: from, c: column }, e: { r: to, c: column } });
  };
  const tagOf = (core: SignalCableDevice['cores'][number]) => core.sourceTag ?? device.id + core.suffix;
  let activeTagRow = start;
  let activeCableRow = start;
  let usedSegments = 0;
  for (const [index, core] of device.cores.entries()) {
    const row = start + index;
    const tag = core.sourceTag ?? device.id + core.suffix;
    const tagFormula = tag.startsWith(device.id)
      ? `${ref(C.equipment, start)}&${quote(tag.slice(device.id.length))}`
      : quote(tag);
    const text = (col: number, value: string | number, formula?: string) => {
      const style = centeredColumns.has(col) ? centerCell(cableStyle, col === C.remark) : cableStyle;
      sheet[address(row, col)] = { t: typeof value === 'number' ? 'n' : 's', v: value, ...(formula ? { f: formula } : {}), s: style };
    };
    for (let col = 0; col < HEADERS.length; col += 1) text(col, '');
    const previous = device.cores[index - 1];
    const sameTag = previous && !previous.blank && !core.blank && previous.segment === core.segment
      && tagOf(previous) === tag && previous.key.split(':').slice(0, -1).join(':') === core.key.split(':').slice(0, -1).join(':');
    if (!sameTag) {
      merge(C.tag, activeTagRow, row - 1);
      activeTagRow = row;
    }
    if (!core.blank && !sameTag) text(C.tag, tag, tagFormula);
    text(C.core, core.number);
    if (!core.blank) {
      const markerSuffix = core.label ? ' ' + core.label : '';
      text(C.marker, tag + markerSuffix, `${ref(C.tag, activeTagRow)}&${quote(markerSuffix)}`);
      text(C.originTerminal, core.terminal);
      if (core.terminalKind && terminalNumber) text(C.terminalNumber, terminalNumber(core.terminalKind, core.terminal, device.cabinet));
    }
    if (!previous || previous.segment !== core.segment) {
      for (const col of cableColumns) merge(col, activeCableRow, row - 1);
      activeCableRow = row;
      const serial = sequence + usedSegments++;
      text(C.sequence, serial);
      text(C.number, `${device.prefix}R${String(serial).padStart(3, '0')}`,
        cableNumberFormula(ref(C.sequence, row), ref(C.origin, start), fromTitle));
      text(C.cable, formatSignalCable([device.segments[core.segment]]));
    }
    if (index !== 0) continue;
    text(C.equipment, device.id);
    text(C.origin, device.cabinet);
    const equipment = ref(C.equipment, start);
    text(C.destination, device.panelDestination ?? device.id,
      device.panelDestination && panel ? detectorDestinationFormula(equipment, panel) : equipment);
  }
  const end = start + device.cores.length - 1;
  merge(C.tag, activeTagRow, end);
  for (const c of cableColumns) merge(c, activeCableRow, end);
  for (const c of deviceColumns) merge(c, start, end);
  if (device.type === 'LAU' && device.cores.length === 5 && device.cores[4].key === 'supply:0V') {
    const feeds = device.cores.flatMap((core, i) => core.supplyFeed ? [{
      value: core.supplyFeed,
      formula: core.supplyFeed === core.terminal ? ref(C.originTerminal, start + i)
        : terminalFormula(start + i, core.terminal, core.supplyFeed),
    }] : []);
    const merged = device.cores[2].suffix === '_R_BZ';
    const ground = device.cores[4].terminal;
    const power = ground.replace('X11:', 'X10:').replace(':0V', ':24V');
    const note = '蜂鸣线短接红灯线';
    const tail = merged ? `${remarkLineBreak}${quote(note)}` : '';
    const joins = feeds.map(feed => `${remarkLineBreak}(${feed.formula})&","`).join('');
    const formula = `SUBSTITUTE(SUBSTITUTE(${ref(C.originTerminal, end)},"X11:","X10:"),":0V",":24V")&"引一路线接至"${joins}${tail}`;
    sheet[address(start, C.remark)] = { t: 's', f: formula,
      v: [power + '引一路线接至', ...feeds.map(feed => feed.value + ','), ...(merged ? [note] : [])].join('\n'), s: remarkStyle };
    merge(C.remark, start, end);
  } else {
    const bridge = device.cores.flatMap((core, index) => core.bridgeTerminal ? [{
      row: start + index, terminal: core.terminal, common: core.bridgeTerminal,
    }] : []);
    if (bridge.length > 1) {
      const commonIndex = device.cores.findIndex(core => core.key === 'DO:_DO_COM:COM');
      const commonRow = start + commonIndex;
      const first = Math.min(commonRow, bridge[0].row);
      const title = '柜内短接';
      const formula = bridge.map(item => `${remarkLineBreak}(${terminalFormula(item.row, item.terminal, item.common)})`).join('');
      sheet[address(first, C.remark)] = {
        t: 's', f: quote(title) + formula, v: [title, ...bridge.map(item => item.common)].join('\n'), s: remarkStyle,
      };
      merge(C.remark, first, Math.max(commonRow, bridge[bridge.length - 1].row));
    }
  }
  sheet['!ref'] = XLSX.utils.encode_range({ s: titleMerge.s, e: { r: end, c: HEADERS.length - 1 } });
  return usedSegments;
}

export function appendSignalExamples(workbook: XLSX.WorkBook, group: string, cases: Array<{ label: string; devices: SignalCableDevice[] }>,
  terminalNumber?: TerminalNumberLookup) {
  const uniqueCases = new Map<string, (typeof cases)[number]>();
  for (const example of cases) {
    const key = example.devices.length
      ? JSON.stringify(example.devices.map(({ presetName: _presetName, ...device }) => device))
      : example.label;
    const existing = uniqueCases.get(key);
    if (!existing) uniqueCases.set(key, { ...example });
    else if (example.label.includes('（默认）') && !existing.label.includes('（默认）')) existing.label += '（默认）';
  }
  const sheet = createSheet(group + ' 信号拉线全量示例');
  let row = firstDataRow;
  let sequence = 1;
  for (const example of uniqueCases.values()) {
    sheet[address(row, 0)] = { t: 's', v: example.label, s: {
      ...cableStyle, font: { ...cableStyle.font, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: '355675' } },
    } };
    mergeExampleHeading(sheet, row);
    row++;
    for (const device of example.devices) {
      sequence += appendDevice(sheet, device, row, sequence, undefined, false, terminalNumber);
      row += device.cores.length;
    }
  }
  sheet['!ref'] = XLSX.utils.encode_range({ s: titleMerge.s, e: { r: row - 1, c: HEADERS.length - 1 } });
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName(group), true);
}

function mergeExampleHeading(sheet: XLSX.WorkSheet, row: number) {
  sheet['!merges']!.push({ s: { r: row, c: 0 }, e: { r: row, c: HEADERS.length - 1 } });
}

function sampleSheets(devices: SignalCableDevice[], panel?: DetectorPanelTable, terminalNumber?: TerminalNumberLookup, legacy = false) {
  const workbook = XLSX.utils.book_new();
  const groups = new Map<string, { sheet: XLSX.WorkSheet; name: string; row: number; sequence: number }>();
  const entries = [...byType(devices)].map(([key, device]) => {
    const variant = device.presetName ? `${device.type}-${device.presetName}` : device.type;
    const label = legacy ? variant : signalSampleGroup(device.type);
    let group = legacy ? undefined : groups.get(label);
    if (!group) {
      const title = legacy ? `${device.cabinet}${cableTitleMarker}样表 · ${variant}` : `${label}${cableTitleMarker}样表`;
      const sheet = createSheet(title);
      XLSX.utils.book_append_sheet(workbook, sheet, sheetName(label), true);
      group = { sheet, name: workbook.SheetNames[workbook.SheetNames.length - 1], row: firstDataRow, sequence: 1 };
      groups.set(label, group);
    }
    const start = group.row;
    group.sequence += appendDevice(group.sheet, device, start, group.sequence, panel, legacy, terminalNumber);
    group.row += device.cores.length;
    return { key, device, sheet: group.sheet, name: group.name, start, end: group.row - 1 };
  });
  return { workbook, entries };
}

export function buildSignalSample(devices: SignalCableDevice[], panel?: DetectorPanelTable, terminalNumber?: TerminalNumberLookup) {
  const { workbook } = sampleSheets(devices, panel, terminalNumber);
  appendDetectorPanel(workbook, devices, panel);
  return workbook;
}

function appendDetectorPanel(workbook: XLSX.WorkBook, devices: SignalCableDevice[], panel?: DetectorPanelTable) {
  if (!devices.some(device => device.panelDestination)) return;
  if (!panel) throw new Error('请先导入侦测器面板详细表。');
  XLSX.utils.book_append_sheet(workbook, panel.sheet, DETECTOR_PANEL_TEMPLATE.name);
}

export function readSignalSample(data: ArrayBuffer) {
  const workbook = XLSX.read(data, { type: 'array', cellStyles: true, bookFiles: true, sheetStubs: true });
  restoreImportedStrikethrough(workbook);
  return workbook;
}

export async function writeSignalWorkbook(workbook: XLSX.WorkBook): Promise<ArrayBuffer> {
  const archive = await JSZip.loadAsync(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }));
  const workbookPath = 'xl/workbook.xml';
  const workbookXml = await archive.file(workbookPath)!.async('string');
  // xlsx-js-style does not serialize Workbook.CalcPr.
  const calculation = '<calcPr calcId="0" calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/>';
  archive.file(workbookPath, workbookXml.replace('</workbook>', calculation + '</workbook>'));
  await Promise.all(archive.file(/^xl\/worksheets\/sheet\d+\.xml$/).map(async part => {
    const xml = await part.async('string');
    // Match Excel's encoding for line breaks in formulas and cached formula results.
    const normalized = xml.replace(/(<(f|v)\b[^>]*>)([^<]*\n[^<]*)(<\/\2>)/g,
      (_match, open, _tag, content, close) => open + content.replace(/\n/g, '&#10;') + close);
    if (normalized !== xml) archive.file(part.name, normalized);
  }));
  return archive.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}

function migrateFormula(formula: string, rows: Map<number, number>, sampleStart: number, groupStart: number, previousLayout: boolean) {
  if (formula.replace(/"(?:[^"]|"")*"/g, '').includes('!')) throw new Error('样表修订公式只支持本设备组内的引用。');
  const shiftColumn = (column: string) => previousLayout
    ? column.replace(/[A-Z]+/i, letters => XLSX.utils.encode_col(currentColumn(XLSX.utils.decode_col(letters.toUpperCase()))))
    : column;
  return formula.replace(/"(?:[^"]|"")*"|(?<![\w.])(?:\$?[A-Z]{1,3}:\$?[A-Z]{1,3}(?![\w.(])|\$?[A-Z]{1,3}\$?\d+(?![\w.(]))/gi, token => {
    if (token.startsWith('"')) return token;
    const parts = /^(\$?[A-Z]{1,3})(\$?)(\d+)$/i.exec(token);
    if (!parts) return token.split(':').map(shiftColumn).join(':');
    const [, sourceColumn, absoluteRow, rowNumber] = parts;
    const shiftedColumn = shiftColumn(sourceColumn);
    const row = Number(rowNumber);
    if (row <= firstDataRow) return shiftedColumn + absoluteRow + rowNumber;
    const column = XLSX.utils.decode_col(shiftedColumn.replace('$', '').toUpperCase());
    const target = row === sampleStart + 1 && mergedColumns.some(col => col === column) ? groupStart : rows.get(row - 1);
    if (target === undefined) throw new Error(`样表公式引用 ${token}，目标设备缺少对应线芯行。`);
    return shiftedColumn + absoluteRow + (target + 1);
  });
}

const editableColumns = new Set<number>([C.tag, C.destination, C.core, C.marker, C.destinationTerminal, C.remark]);
const formulaColumns = new Set<number>([C.tag, C.destination, C.marker]);
const valueKey = (cell: XLSX.CellObject | undefined) => cell?.f ? `=${cell.f}` : String(cell?.v ?? '');

export function buildSignalWorkbooks(devices: SignalCableDevice[], revised: XLSX.WorkBook, panel?: DetectorPanelTable, terminalNumber?: TerminalNumberLookup) {
  const legacy = revised.SheetNames.some(name => getExcelCellString(revised.Sheets[name].A1).includes(`${cableTitleMarker}样表 · `));
  const { entries } = sampleSheets(devices, panel, terminalNumber, legacy);
  const samples = new Map(entries.map(entry => {
    const sheet = revised.Sheets[entry.name];
    const range = sheet?.['!ref'] && XLSX.utils.decode_range(sheet['!ref']);
    const previousLayout = !!range && range.e.c === previousHeaders.length - 1;
    const headers = previousLayout ? previousHeaders : HEADERS;
    if (!range || range.e.r !== XLSX.utils.decode_range(entry.sheet['!ref']!).e.r || range.e.c !== headers.length - 1 ||
      !headers.every((header, col) => getExcelCellString(sheet[address(1, col)]) === header) ||
      getExcelCellString(sheet[address(entry.start, C.equipment)]) !== entry.device.id ||
      !sheet['!merges']?.some(({ s, e }) => s.r === 0 && s.c === 0 && e.r === 0 && e.c === headers.length - 1)) {
      throw new Error(`样表「${entry.name}」与当前 IO 和接线配置不匹配，请使用本次生成的样表并保留表头及行数。`);
    }
    for (let row = entry.start; row <= entry.end; row += 1) {
      for (let col = 0; col < HEADERS.length; col += 1) {
        if (editableColumns.has(col) || col === C.terminalNumber) continue;
        const cell = address(row, previousLayout ? oldColumn(col) : col);
        const legacyNumber = col === C.number && sheet[cell]?.f
          === `${quote(entry.device.prefix + 'R')}&TEXT(${ref(C.sequence, row)},"000")`;
        if (!legacyNumber && valueKey(sheet[cell]) !== valueKey(entry.sheet[address(row, col)])) {
          throw new Error(`样表「${entry.name}」的 ${cell} 由源 IO 或接线配置生成，请在相应来源中修改后重新导出样表。`);
        }
      }
    }
    return [entry.key, { ...entry, revised: sheet, previousLayout }] as const;
  }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, createInstructionsSheet(), '表格说明');
  appendDetectorPanel(workbook, devices, panel);
  const cabinetGroups = new Map<string, SignalCableDevice[]>();
  for (const device of devices) {
    const group = cabinetGroups.get(device.cabinet);
    if (group) group.push(device);
    else cabinetGroups.set(device.cabinet, [device]);
  }
  for (const [cabinet, list] of cabinetGroups) {
    const first = samples.get(sampleKey(list[0]))!;
    const sheet = createSheet(`${cabinet}${cableTitleMarker}表`, first.revised, first.previousLayout);
    let start = firstDataRow;
    let sequence = 1;
    for (const device of list) {
      sequence += appendDevice(sheet, device, start, sequence, panel, true, terminalNumber);
      const sample = samples.get(sampleKey(device))!;
      const targetByCore = new Map(device.cores.map((core, i) => [core.key, start + i]));
      const rowMap = new Map<number, number>();
      sample.device.cores.forEach((core, i) => {
        const target = targetByCore.get(core.key);
        if (target !== undefined) rowMap.set(sample.start + i, target);
      });
      const headerColumns = new Set<number>(mergedColumns);
      let planned = 0;
      let written = 0;
      for (let col = 0; col < HEADERS.length; col += 1) {
        if (col === C.terminalNumber) continue;
        const mapping = col === C.destination ? new Map([[sample.start, start]]) : rowMap;
        for (const [from, to] of mapping) {
          if (device.cores[to - start].blank && col !== C.core) continue;
          if (headerColumns.has(col) && (from !== sample.start || to !== start)) continue;
          const key = address(to, col);
          const sourceCell = address(from, sample.previousLayout ? oldColumn(col) : col);
          const input = sample.revised[sourceCell];
          const baseline = sample.sheet[address(from, col)];
          if (input?.s) {
            const style = withCableFont(input.s);
            sheet[key].s = centeredColumns.has(col) ? centerCell(style, col === C.remark) : style;
          }
          const height = sample.revised['!rows']?.[from];
          if (height) sheet['!rows']![to] = height;
          if (!editableColumns.has(col) || (col !== C.destinationTerminal && valueKey(input) === valueKey(baseline))) continue;
          if (col === C.remark && input?.f &&
            input.f === baseline?.f?.split(remarkLineBreak).join('&CHAR(10)&')) continue;
          if (col === C.destination && device.panelDestination && panel && input?.f
            && isDefaultDetectorDestinationFormula(input.f, ref(C.equipment, from), panel)) continue;
          planned += 1;
          if (input?.f) {
            try {
              sheet[key] = { ...sheet[key], f: migrateFormula(input.f, rowMap, sample.start, start, sample.previousLayout), v: '' };
            } catch (error) {
              const core = device.cores[to - start];
              const point = col === C.destination ? '' : `，点位「${core.sourceTag ?? device.id + core.suffix}」`;
              const reason = error instanceof Error ? error.message : String(error);
              throw new Error(
                `样表「${sample.name}」!${sourceCell}（${HEADERS[col]}，样例设备「${sample.device.id}」），`
                + `目标盘柜「${cabinet}」!${key}，设备「${device.id}」${point}。${reason} 原公式：=${input.f}`,
              );
            }
          } else if (formulaColumns.has(col)) {
            sheet[key] = { ...sheet[key], t: 's', v: String(input?.v ?? ''), f: quote(String(input?.v ?? '')) };
          } else {
            sheet[key] = { ...sheet[key], t: input?.t ?? 's', v: input?.v ?? '' };
          }
          written += 1;
        }
      }
      if (planned !== written) throw new Error(`设备「${device.id}」的样表写入数量与计划不一致。`);
      for (const original of sample.revised['!merges'] ?? []) {
        const merge = sample.previousLayout ? {
          s: { ...original.s, c: currentColumn(original.s.c) }, e: { ...original.e, c: currentColumn(original.e.c) },
        } : original;
        if (merge.e.r < sample.start || merge.s.r > sample.end || merge.e.c >= HEADERS.length) continue;
        if (merge.s.c <= C.terminalNumber && merge.e.c >= C.terminalNumber) {
          throw new Error(`样表「${sample.name}」的合并区域 ${XLSX.utils.encode_range(original)} 与自动生成的端子编号列冲突。`);
        }
        if (merge.s.r < sample.start || merge.e.r > sample.end) {
          throw new Error(`样表「${sample.name}」的合并区域 ${XLSX.utils.encode_range(merge)} 跨越了设备区块。`);
        }
        if (merge.s.c === merge.e.c && (headerColumns.has(merge.s.c) ||
          sample.sheet['!merges']?.some(item => XLSX.utils.encode_range(item) === XLSX.utils.encode_range(merge)))) continue;
        const rows = Array.from({ length: merge.e.r - merge.s.r + 1 }, (_, i) => rowMap.get(merge.s.r + i));
        const first = rows[0];
        if (first === undefined || rows.some((row, i) => row !== first + i)) continue;
        const target = { s: { c: merge.s.c, r: first }, e: { c: merge.e.c, r: rows[rows.length - 1]! } };
        if (sheet['!merges']!.some(existing => existing.s.r <= target.e.r && existing.e.r >= target.s.r
          && existing.s.c <= target.e.c && existing.e.c >= target.s.c)) throw new Error(`设备「${device.id}」的样表合并区域与成品列冲突。`);
        for (let r = target.s.r; r <= target.e.r; r += 1) {
          for (let c = target.s.c; c <= target.e.c; c += 1) {
            if (r === target.s.r && c === target.s.c) continue;
            const cell = address(r, c);
            const fromRow = merge.s.r + r - target.s.r;
            if (valueKey(sample.revised[address(fromRow, sample.previousLayout ? oldColumn(c) : c)])
              || (!editableColumns.has(c) && valueKey(sheet[cell]))) {
              throw new Error(`设备「${device.id}」的样表合并区域覆盖了 ${cell}。`);
            }
            if (c === C.tag) {
              const core = device.cores[r - start];
              const firstCore = device.cores[target.s.r - start];
              if (target.s.c !== C.tag || core.suffix !== firstCore.suffix) {
                throw new Error(`设备「${device.id}」的合并区域覆盖了不同 IO 点位的 ${cell}。`);
              }
              const marker = sheet[address(r, C.marker)];
              const suffix = core.label ? ' ' + core.label : '';
              if (marker.f === `${ref(C.tag, r)}&${quote(suffix)}`) {
                marker.f = `${ref(C.tag, target.s.r)}&${quote(suffix)}`;
              }
            }
            sheet[cell] = { t: 's', v: '', s: sheet[cell].s };
          }
        }
        sheet['!merges']!.push(target);
      }
      start += device.cores.length;
    }
    XLSX.utils.book_append_sheet(workbook, sheet, sheetName(cabinet), true);
  }
  return workbook;
}
