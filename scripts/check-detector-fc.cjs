const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const XLSX = require('xlsx-js-style');
const { buildSync } = require('esbuild');

const { outputFiles } = buildSync({
  stdin: {
    resolveDir: path.resolve(__dirname, '../src'),
    contents: "export * from './components/tools/DetectorFCSyncTool'; export * from './export/template/WorkbookTemplateContract'; export { PRESET_DEVICE_TYPES } from './types';",
  },
  platform: 'node', packages: 'external', bundle: true, write: false, define: { 'import.meta.url': '""' },
});
const compiled = { exports: {} };
new Function('module', 'exports', 'require', outputFiles[0].text)(compiled, compiled.exports, require);
const { processDetectorSource, readDetectorIoWorkbook, readTapeWorkbook, DET_INTERNAL_FCS, PRESET_DEVICE_TYPES,
  IO_WORKBOOK_TEMPLATE, IO_DETAIL_HEADERS, IO_DETAIL_COLUMNS } = compiled.exports;
const det = PRESET_DEVICE_TYPES.find(entry => entry.name === 'DET');
const source = fs.readFileSync(path.resolve(__dirname, '../模板文件/STEP7/FC_DET.txt'), 'utf8').replace(/\r\n/g, '\n');
const single = source.slice(0, source.indexOf('\nNETWORK\nTITLE =DET002')) + '\nEND_FUNCTION';
assert.ok(single.includes('DB60.DET001'));
const normal = { id: 'DET001', tag: 'GAS', dbNumber: 60, base: 56, kind: 'normal' };
const oxygen = { id: 'DET_O2_001', tag: 'OXY', dbNumber: 59, base: 62, kind: 'oxygen' };
const tape = { id: 'DET_TAPE_001', tag: 'TAPE', dbNumber: 51, base: 56, kind: 'tape' };
const template = item => single.replace('FUNCTION FC 60', 'FUNCTION FC ' + item.dbNumber)
  .replace('DB60.DET001', 'DB' + item.dbNumber + '.' + item.id);
const items = (...entries) => new Map(entries.map(item => [item.id, item]));
const opts = (preset, fc = DET_INTERNAL_FCS[2]) => ({
  normalPreset: preset, oxygenPreset: preset, internalFc: fc.fc, lauCount: fc.lau, geCount: fc.ge,
});
function ioBook(tag, omit = '') {
  const book = XLSX.utils.book_new();
  for (const name of IO_WORKBOOK_TEMPLATE.fixedSheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([]), name);
  const rows = [IO_DETAIL_HEADERS];
  for (const [suffix, address] of [['A2', 'I32.3'], ['PV', 'PIW 512'], ['SF', 'I10.0'], ['A1', 'I21.2']]) {
    if (suffix === omit) continue;
    const row = [];
    row[IO_DETAIL_COLUMNS.tagName.index] = tag + '_' + suffix;
    row[IO_DETAIL_COLUMNS.ioAddress.index] = address;
    row[IO_DETAIL_COLUMNS.description.index] = '测试_当前值';
    rows.push(row);
  }
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'RIO');
  return book;
}
function readIo(item, preset, omit) {
  const config = { ...det, selectedPresetName: preset };
  return readDetectorIoWorkbook(ioBook(item.tag, omit), items(item), { normal: config, oxygen: config });
}
function checkNetwork(text, mode, inputs) {
  const normalized = text.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '');
  assert.ok(normalized.includes('SIG_MODE:=' + mode + ','));
  for (const [index, name] of ['FLT_IN', 'ALM0_IN', 'ALM1_IN', 'ALM2_IN'].entries()) {
    const bit = '0.' + index;
    assert.ok(normalized.includes(name + ':=L' + bit + ','), name);
    const address = inputs[index] || 'DB5.DBX0.0';
    assert.ok(normalized.includes('A' + address + ';=L' + bit + ';'), name + ' expected ' + address + ' at L' + bit + '\n' + text);
  }
}
const full = '一二故障干接';
const expected = ['DB3.DBX10.0', null, 'DB3.DBX21.2', 'DB3.DBX32.3'];
for (const item of [normal, oxygen]) {
  for (const [preset, mode, values] of [[full, 3, expected], ['单模拟量', 0, []],
    ['二段干接', 5, [null, null, null, expected[3]]], ['一二段干接', 6, [null, null, ...expected.slice(2)]]]) {
    const io = readIo(item, preset);
    for (const fc of DET_INTERNAL_FCS) {
      const result = processDetectorSource(template(item), items(item), io, opts(preset, fc));
      checkNetwork(result.text, mode, values);
    }
    if (item === oxygen) {
      const result = processDetectorSource(template(item), items(item), io, { ...opts(preset), slopeOxygen: true });
      assert.match(result.text, /CALL FC\s+109/);
      checkNetwork(result.text, mode, values);
    }
  }
}
const missing = readIo(normal, full, 'A1');
assert.match(missing.get(normal.id).warnings.join(), /GAS_A1/);
checkNetwork(processDetectorSource(single, items(normal), missing, opts(full)).text, 3, [expected[0], null, null, expected[3]]);
const tapeBook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(tapeBook, XLSX.utils.aoa_to_sheet([
  ['侦测器名称', 'AI_IN', 'ALM0_IN', 'ALM1_IN', 'ALM2_IN', 'FLT_IN'],
  ['TAPE', 'MD 12', 'I11.1', 'I21.2', 'I32.3', 'I10.0'],
]), 'TAPE');
for (const tapeMode2 of [false, true]) {
  const result = processDetectorSource(template(tape), items(tape), new Map(),
    { ...opts(full), tapeMode2, tape: readTapeWorkbook(tapeBook, items(tape)) });
  checkNetwork(result.text, tapeMode2 ? 2 : 1, tapeMode2 ? [expected[0], 'DB3.DBX11.1', ...expected.slice(2)] : []);
}
const io = readIo(normal, full);
const mixed = processDetectorSource(single + '\n' + template(oxygen), items(normal, oxygen),
  new Map([...io, ...readIo(oxygen, '二段干接')]), { ...opts(full), oxygenPreset: '二段干接' });
const [gasBlock, oxygenBlock] = mixed.text.split('NETWORK').slice(1);
checkNetwork(gasBlock, 3, expected);
checkNetwork(oxygenBlock, 5, [null, null, null, expected[3]]);
// 已有网络迁到新增 FC 后，再补齐第二个设备，每个设备应当只生成一次。
const moved = { ...normal, dbNumber: 61 };
const extra = { ...moved, base: 112, id: 'DET002', tag: 'NEXT' };
const extended = processDetectorSource(single, items(moved, extra), new Map([...io, ...readIo(extra, full)]), opts(full));
assert.equal(extended.text.match(/^NETWORK\s*$/gm).length, 2);
assert.equal(extended.text.match(/DB61\.DET002/g).length, 1);
for (const block of extended.text.split('NETWORK').slice(1)) checkNetwork(block, 3, expected);
const run = text => processDetectorSource(text, items(normal), io, opts(full)).text;
const reversed = single.replace(/(      A     DB5[^]*?BLD   103; *\n){4}/, block =>
  block.match(/      A     DB5[^]*?BLD   103; *\n/g).reverse().join(''));
assert.notEqual(single, reversed);
const edited = reversed.replace('A     DB5.DBX    0.0;', 'AN    DB8.DBX    7.1; // keep').replace(/\n/g, '\r\n');
const updated = run(edited);
assert.match(updated, /AN\s+DB3\.DBX\s+32\.3; \/\/ keep *\r\n/);
assert.equal(run(updated), updated);
assert.throws(() => run(single.replace(/ALM1_IN\s*:= L\s+0.2/, 'ALM1_IN := L 0.0')), /ALM1_IN/);
assert.throws(() => run(single.replace(/=\s+L\s+0.2;/, '= L 0.0;')), /L\s*0\.[02]/);
assert.throws(() => run(single.replace(/=\s+L\s+0.2;/, 'O DB1.DBX 0.0;\n= L 0.2;')), /L\s*0\.2/);
// 给整份模板的每个设备分配独立字节，检出跨网络串写。
const devices = new Map();
const addresses = new Map();
for (const [, db, id] of source.matchAll(/\bDET\s*:=\s*DB(\d+)\.(DET\d+)/g)) {
  const n = devices.size + 1;
  devices.set(id, { ...normal, id, tag: 'TEST_' + n, dbNumber: Number(db), base: ((n - 1) % 80 + 1) * 56 });
  addresses.set(id, { id, description: 'Test', piw: 'PIW 512', digital: {
    FLT_IN: 'DB3.DBX ' + n + '.0', ALM1_IN: 'DB3.DBX ' + n + '.2', ALM2_IN: 'DB3.DBX ' + n + '.3',
  } });
}
const all = processDetectorSource(source, devices, addresses, opts(full));
// 旧版将迁入 FC60 的 10 个网络和补齐的 70 个网络误计为 150 个。
const ten = source.slice(0, source.indexOf('\nNETWORK\nTITLE =DET011'))
  .replace('FUNCTION FC 60', 'FUNCTION FC 61').replaceAll('DB60.', 'DB61.') + '\nEND_FUNCTION';
const first80 = new Map([...devices].slice(0, 80));
const migrated = processDetectorSource(ten, first80, addresses, opts(full));
assert.equal(migrated.updated, 10);
assert.equal(migrated.added, 70);
assert.deepEqual([...migrated.text.matchAll(/\bDET\s*:=\s*DB60\.(DET\d+)/g)].map(m => m[1]), [...first80.keys()]);
const networks = text => text.split(/^NETWORK\s*$/m).slice(1);
const blocks = networks(all.text).filter(block => /\bDET\s*:=\s*DB\d+\.DET\d+/i.test(block));
assert.equal(devices.size, 1600);
assert.equal(networks(all.text).length, networks(source).length);
assert.deepEqual(blocks.map(block => block.match(/\bDET\s*:=\s*DB\d+\.(DET\d+)/)[1]), [...devices.keys()]);
assert.equal(all.updated, devices.size);
blocks.forEach((block, i) => checkNetwork(block, 3, [
  'DB3.DBX' + (i + 1) + '.0', null, 'DB3.DBX' + (i + 1) + '.2', 'DB3.DBX' + (i + 1) + '.3',
]));
// 每个 FC 均以独立的 SAVE/BEC 网络收尾，必须保留在设备调用之后。
const endings = text => [...text.matchAll(/^NETWORK\nTITLE =\s+A\s+DB5\.DBX\s+0\.1;\s+SAVE\s*;\s+BEC\s*;\s*END_FUNCTION/gm)].map(m => m[0]);
assert.equal(endings(source).length, 20);
assert.deepEqual(endings(all.text), endings(source));
// 取消原设备，同时保留前置和收尾逻辑。仅新增的设备也应插入原设备所在处。
const prefix = 'NETWORK\nTITLE =开头\n      NOP   0;\n';
const withTail = single.replace('NETWORK', prefix + 'NETWORK').replace('END_FUNCTION', endings(source)[0]);
const next = { ...extra, dbNumber: 60 };
const replaced = processDetectorSource(withTail, items(next), readIo(next, full), opts(full));
assert.equal(replaced.removed, 1);
assert.equal(replaced.added, 1);
assert.ok(replaced.text.includes(prefix + 'NETWORK\nTITLE =DET002'));
assert.ok(replaced.text.endsWith(endings(source)[0]));
assert.doesNotMatch(replaced.text, /DB60\.DET001/);
assert.throws(() => processDetectorSource(source, new Map([...devices, ['DET9999', { ...normal, id: 'DET9999' }]]),
  new Map([...addresses, ['DET9999', io.get(normal.id)]]), opts(full)), /FC60 网络数量 81/);
console.log('DET FC dry contacts OK: normal, oxygen, slope, TAPE, template guards and', all.updated, 'networks.');
