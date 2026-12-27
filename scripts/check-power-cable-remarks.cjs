const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { buildSync } = require('esbuild');
const XLSX = require('xlsx-js-style');

function loadModule(entry) {
  const { outputFiles } = buildSync({
    entryPoints: [resolve(__dirname, '..', entry)],
    bundle: true, packages: 'external', platform: 'node', write: false,
  });
  const compiled = { exports: {} };
  new Function('module', 'exports', 'require', outputFiles[0].text)(compiled, compiled.exports, require);
  return compiled.exports;
}

const { readPowerCableSource, applyPowerCableColumn } = loadModule('src/export/tools/PowerLoadParser.ts');
const { CableRowWriter, generatePowerCableWorkbook, allocatePowerCableSheetNames } = loadModule('src/export/tools/PowerCableExporter.ts');

function writeWorkbook(workbook) {
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

const noteText = '  安装前核对\n第二行  ';
const cableType = 'YJV 3*1mm²';

function makeLoadSheet({ threePhase = false, remarks = true, note = noteText } = {}) {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'P', 'BRAND', 'AT', 'IC/KA', 'KW', 'R', ...(threePhase ? ['S', 'T'] : []),
      '设备', '线型', ...(remarks ? ['备注'] : [])],
    ['Q01', 2, '', 10, 6, 1, 1, ...(threePhase ? [null, null] : []),
      'DEVICE_A', cableType, ...(remarks ? [note] : [])],
    ['Q02', 2, '', 10, 6, 1, 1, ...(threePhase ? [null, null] : []),
      'DEVICE_B', cableType],
    ['Q03', null, '', 10, 6, 1, 1, ...(threePhase ? [null, null] : []),
      'DEVICE_C', '', ...(remarks ? [42] : [])],
  ]);
  if (remarks) sheet[threePhase ? 'L4' : 'J4'].s = { numFmt: '0.00' };
  return sheet;
}

async function importSource(entries) {
  const workbook = XLSX.utils.book_new();
  for (const [name, sheet] of entries) XLSX.utils.book_append_sheet(workbook, sheet, name);
  return readPowerCableSource(new File([writeWorkbook(workbook)], 'power-load.xlsx'));
}

function mergeRanges(sheet, column) {
  return (sheet['!merges'] ?? [])
    .filter(merge => merge.s.c === column && merge.e.c === column)
    .map(merge => XLSX.utils.encode_range(merge));
}

async function main() {
  const namedPanels = ['DCP', 'DCP', '表格说明', '综述', 'PN/01',
    'A'.repeat(31) + 'X', 'A'.repeat(31) + 'Y', '', ''].map(panelName => ({
    meta: { title: '', panelName, powerType: '', location: '' },
    rows: [], warnings: [],
  }));
  const outputNames = [...allocatePowerCableSheetNames(namedPanels).values()];
  assert.equal(outputNames.length, namedPanels.length);
  assert.equal(new Set(outputNames.map(name => name.toLocaleLowerCase())).size, outputNames.length);
  assert.ok(outputNames.every(name => name.length > 0 && name.length <= 31 && !/[:\\/?*\[\]]/.test(name)));
  const namedWorkbook = generatePowerCableWorkbook(namedPanels);
  assert.doesNotThrow(() => writeWorkbook(namedWorkbook));
  assert.deepEqual(namedWorkbook.SheetNames.slice(0, 2), ['表格说明', '综述']);
  assert.equal(namedWorkbook.SheetNames.length, namedPanels.length + 2);

  for (const threePhase of [false, true]) {
    const otherNote = '相同设备名在另一盘柜的备注';
    const source = await importSource([
      ['Panel01', makeLoadSheet({ threePhase })],
      ['Panel02', makeLoadSheet({ threePhase, note: otherNote })],
    ]);
    const independent = applyPowerCableColumn(source, source.suggestedColumn);
    independent.sheets[0].rows[0].cancelled = true;
    const generated = generatePowerCableWorkbook(independent.sheets);
    const beforeWrite = generated.Sheets.Panel01;
    assert.equal(beforeWrite.K3.s.alignment.wrapText, true);
    for (let row = 3; row <= 5; row++) {
      for (const column of 'ABCDEFGHIJK') {
        assert.equal(beforeWrite[column + row].s.font.strike, true, column + row);
      }
    }

    const reopened = XLSX.read(writeWorkbook(generated));
    const sheet = reopened.Sheets.Panel01;
    assert.deepEqual(reopened.SheetNames, ['表格说明', '综述', 'Panel01', 'Panel02']);
    assert.deepEqual(mergeRanges(sheet, 1), ['B3:B5', 'B6:B8']);
    assert.deepEqual(mergeRanges(sheet, 10), ['K3:K5', 'K6:K8']);
    assert.equal(sheet.K3.v, noteText);
    for (const address of ['K4', 'K5', 'K6', 'K7', 'K8']) assert.equal(sheet[address]?.v ?? '', '');
    assert.equal(sheet.K9.v, '42.00');
    assert.equal(sheet.C3.f, '"P"&TEXT(A3,"000")');
    assert.equal(reopened.Sheets.Panel02.K3.v, otherNote);

    const legacyColumn = source.columns.find(column => column.header === '备注').index;
    const legacy = applyPowerCableColumn(source, legacyColumn);
    const legacySheet = generatePowerCableWorkbook(legacy.sheets).Sheets.Panel01;
    assert.equal(legacy.sheets[0].rows[0].cableLineType, noteText.trim());
    assert.equal(legacySheet.K3.v, '');
    assert.deepEqual(mergeRanges(legacySheet, 10), []);
  }

  const noRemarks = await importSource([['Panel01', makeLoadSheet({ remarks: false })]]);
  const sheet = generatePowerCableWorkbook(applyPowerCableColumn(noRemarks, noRemarks.suggestedColumn).sheets).Sheets.Panel01;
  assert.deepEqual(mergeRanges(sheet, 1), ['B3:B5', 'B6:B8']);
  assert.deepEqual(mergeRanges(sheet, 10), []);
  assert.equal(sheet.K3.v, '');

  const occupied = { K4: { t: 's', v: '保留内容' } };
  const writer = new CableRowWriter(occupied, [], 2, 3, 1);
  writer.remark = noteText;
  assert.throws(() => writer.write(), /K4 已有内容/);
  assert.equal(occupied.K4.v, '保留内容');
  console.log('Power cable remark checks passed.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
