const assert = require('node:assert/strict');
const fs = require('node:fs');
const { resolve } = require('node:path');
const { buildSync } = require('esbuild');
const XLSX = require('xlsx-js-style');

function load(entry) {
  const { outputFiles } = buildSync({
    entryPoints: [resolve(__dirname, '..', 'src', entry)],
    bundle: true, packages: 'external', platform: 'node', write: false,
    define: { 'import.meta.url': '""' },
  });
  const compiled = { exports: {} };
  new Function('module', 'exports', 'require', outputFiles[0].text)(compiled, compiled.exports, require);
  return compiled.exports;
}

const { readGECommunicationWorkbook, readGEIoWorkbook, processGESource } = load('components/tools/GESyncTool.tsx');
const { IO_DETAIL_COLUMNS: columns, IO_DETAIL_HEADERS, IO_WORKBOOK_TEMPLATE } = load('export/template/WorkbookTemplateContract.ts');
const source = fs.readFileSync(resolve(__dirname, '../模板文件/STEP7/FC_GE_10.txt'), 'utf8').replace(/\r\n/g, '\n');
const template = source.slice(0, source.indexOf('\nNETWORK\nTITLE =GE0002')) + '\nEND_FUNCTION';
assert.match(template, /DB221\.GE0001/);
const header = [null, 'IO-LIST-Tagname', 'PLC-Tagname', 'DB'];
const example = 'GAS_F1L20_S10_C4F6_VMB02A-05_MS_RSD';
const cases = [
  [example, '', 'valve'], ['TAG001', 'VMB', 'valve'], ['TAG002', 'Gas Cabinet', 'gas'],
  ['A_GC01A_RSD', '', 'gas'], ['A_VMP23B_RSD', '', 'valve'], ['A_vdpA02_RSD', 'VDP', 'valve'],
  ['B_VMB02A-05', '自定义', null], ['C_VMB02A-05', '非预设', null], ['D_VMB02A-05', 'GC', null],
  ['GC01_VMB02A', '', null], ['GROUP01', '', null], ['XI_VDB00', '设备VDB', null],
  ['X_BSGR123A', 'BSGR', 'gas'], ['abc', 'Mixer', 'gas'], ['X_GR07A', 'GR', 'gas'],
  ['X_BSGS1B', '', 'gas'], ['VDB-01', 'vdb', 'valve'], ['Y_VMP1A', 'VMP', 'valve'],
  ['X_GC20', 'VMB', null], ['A_VMB01A', 'DET', null], ['TAG003', 'FAN', 'fan'],
  ['TAG004', 'PA', 'broadcast'], ['TAG005', 'ACS', 'access'], ['A_VMB001_TEST', 'VMB', 'valve'],
  ['NO_TYPE', '', null], ['TAG006', 'EEF', 'fan'], ['TAG007', 'PAS', 'broadcast'],
];
const geId = i => 'GE' + String(i + 1).padStart(4, '0');
const comm = XLSX.utils.book_new();
const io = XLSX.utils.book_new();
for (const name of IO_WORKBOOK_TEMPLATE.fixedSheets) XLSX.utils.book_append_sheet(io, XLSX.utils.aoa_to_sheet([]), name);
function ioRow(tag, equipment, i) {
  const row = [];
  row[columns.tagName.index] = tag;
  row[columns.equipment.index] = equipment;
  row[columns.ioAddress.index] = 'Q' + i + '.2';
  row[columns.description.index] = 'Test ' + i;
  return row;
}
const sheet = rows => XLSX.utils.aoa_to_sheet(rows);
const rows = cases.map(([tag, equipment], i) => ioRow(tag, equipment, i));
const geRows = cases.map(([tag], i) => ['', tag, geId(i), 'DB221']);
geRows.push(['', '', geId(cases.length)], ['', 'STRIKE', geId(cases.length + 1)]);
const geSheet = sheet([[], header, ...geRows]);
geSheet['B' + (geRows.length + 2)].s = { font: { strike: true } };
XLSX.utils.book_append_sheet(comm, geSheet, 'GC&VDB&VMB_1');
for (const [i, [name, id, db]] of [['风机','FAN001',211], ['门禁','ACS001',212], ['广播','PA001',213]].entries()) {
  XLSX.utils.book_append_sheet(comm, sheet([[], header, ['', name, id, 'DB' + db]]), name);
  rows.push(ioRow(name, '', i + cases.length));
}
XLSX.utils.book_append_sheet(io, sheet([IO_DETAIL_HEADERS, ...rows]), 'A');
XLSX.utils.book_append_sheet(io, sheet([IO_DETAIL_HEADERS, ioRow(example, 'GC', 0)]), 'B');
const all = readGECommunicationWorkbook(comm).items;
const allowed = new Set(['A']);
const points = readGEIoWorkbook(io, all, allowed);
assert.equal(points.size, cases.length + 3);
assert.equal(points.get('FAN001').isolation, 'fan');
assert.equal(points.get('ACS001').isolation, 'access');
assert.equal(points.get('PA001').isolation, 'broadcast');
const picks = { GE0001: 'gas' }; // 手动输入不能覆盖已确定的预设。
for (const [i, [tag,, expected]] of cases.entries()) {
  const point = points.get(geId(i));
  assert.equal(point.isolation, expected ?? undefined, tag);
  if (!expected) {
    assert.ok(point.reason && point.location === 'A!Q' + (i + 2));
    picks[point.id] = 'access';
  }
}
assert.match(points.get('GE0007').reason, /非预设/);
assert.match(points.get('GE0009').reason, /冲突/);
assert.throws(() => readGEIoWorkbook(io, all), /重复/);
assert.throws(() => processGESource(template, all, points), /GE0007 尚未选择/);
const addresses = { valve:'4.4', gas:'4.2', fan:'3.2', access:'3.0', broadcast:'3.4' };
const direct = processGESource(template, all, points, picks);
const localTemplate = template.replace('      CALL FC', '      A DB5.DBX 0.0;\n      = L 0.0;\n      A DB5.DBX 0.0;\n      = L 0.1;\n      CALL FC')
  .replace(/(ISO1\s*:= )DB5.DBX\s+3.6/, '$1L 0.0').replace(/(ISO2\s*:= )DB5.DBX\s+4.4/, '$1L 0.1');
const local = processGESource(localTemplate, all, points, picks);
for (const output of [direct, local]) {
  const blocks = output.text.replace(/\s+/g, '').split('NETWORK').slice(1);
  assert.equal(blocks.length, cases.length);
  blocks.forEach((block, i) => {
    const address = addresses[cases[i][2] || picks[geId(i)]];
    assert.ok(block.includes(output === direct ? 'ISO1:=DB5.DBX3.6,ISO2:=DB5.DBX' + address + ',' :
      'ADB5.DBX3.6;=L0.0;ADB5.DBX' + address + ';=L0.1;'), block);
    assert.ok(block.includes('ISO3:=DB5.DBX0.0,ISO4:=DB5.DBX0.0,ISO5:=DB5.DBX0.0,Q:=DB4.DBX' + i + '.2,GE:=DB221.' + geId(i)));
  });
}
assert.throws(() => processGESource(localTemplate.replace('L 0.1,','L 0.0,'), all, points, picks), /ISO2/);
const key = XLSX.utils.encode_cell({r:1, c:columns.equipment.index});
io.Sheets.A[key] = { t:'s', v:'VMB', s:{font:{strike:true}} };
assert.throws(() => readGEIoWorkbook(io, all, allowed), /删除线/);
console.log('GE isolation OK:', cases.length, 'GE points, 3 auxiliary sheets, direct + local inputs, manual and conflict checks.');
