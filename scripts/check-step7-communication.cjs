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

const { generateStep7CommunicationTable } = load('export/tools/Step7CommunicationTable.ts');
const { preserveStep7CommunicationFormatting } = load('export/tools/Step7CommunicationRaw.ts');
const tool = name => load('components/tools/' + name + 'SyncTool.tsx');
const { parseDetCommunicationData, writeDetComments } = tool('DET');
const { parseUdtCommunicationData, writeUdtComments } = tool('UDT');
const { readDetectorCommunicationWorkbook } = tool('DetectorFC');
const { readCommunication: readEmo } = tool('EMO');
const { readCommunication: readLau, processSource: processLau } = tool('LAU');
const { readGECommunicationWorkbook } = tool('GE');
const { readVGCommunicationWorkbook } = tool('VG');
const { readPTHTCommunicationWorkbook } = tool('PTHT');

const template = name => fs.readFileSync(resolve(__dirname, '..', '模板文件', name));
const rawStep7 = template('模版程序-SCADA-CPU通讯点表STEP7.xlsx');
const rawTia1500 = template('CPU通讯点表1500首个sheet.xlsx');
const read = bytes => XLSX.read(bytes, { type: 'buffer', cellStyles: true, bookFiles: true });
const step7 = read(rawStep7);
const templates = { step7, tia1500: read(rawTia1500), rawStep7, rawTia1500 };
const plc = { plcType: 'siemens', cabinets: [{ name: 'RIO' }] };
function point(equipmentType, equipmentId, ioType = 'DI', tagName = equipmentId + '_IO') {
  return { equipmentType, equipmentId, tagName, ioType, cabinetName: 'RIO', sheetName: 'RIO', row: 2 };
}
const points = [
  point('DET', 'AREA_01'), point('DET', 'AREA_01', 'AI'), point('DET', 'AREA_O2_1'),
  point('EMO', 'STOP_A'), point('UVIR', 'UV_A'), point('SEI', 'EQ_A'),
  point('LAU', 'LIGHT_A'), point('VG', 'VAC_A'), point('GC', 'GAS_A', 'DO'),
  point('PT', 'PS_01', 'AI'), { ...point('DET', 'UNUSED'), cancelled: true },
];
const generate = (tableType, ioDetails) => generateStep7CommunicationTable(templates, { plc, tableType, ioDetails }).workbook;

function checkTools(book) {
  // 模拟旧表或手改的 A 列。即使 A 列给出另一个有效编号，也不能影响 DB/FC。
  for (const [name, address, text] of [
    ['DET01', 'A4', 'DET002'], ['EMO', 'A5', 'EMO002'], ['LAU', 'A4', 'LAU002'],
    ['GC&VDB&VMB_1', 'A4', 'GE0002'], ['VG ', 'A4', 'PSG002'], ['PT_TT', 'A4', 'PT002'],
  ]) book.Sheets[name][address] = { t: 's', v: text, s: { font: { strike: true } } };
  const det = parseDetCommunicationData(book);
  assert.equal(det.comments.get('DET001'), 'AREA_01');
  assert.equal(det.comments.get('DET_O2_001'), 'AREA_O2_1');
  assert.equal(det.comments.get('DET002'), '');
  for (const [type, id, tag, dbNumber] of [
    ['EMO', 'EMO001', 'STOP_A', 121], ['UVIR', 'UVIR01', 'UV_A', 161],
    ['EQ', 'EQ01', 'EQ_A', 131], ['GE', 'GE0001', 'GAS_A_IO', 221],
  ]) {
    const data = parseUdtCommunicationData(book, type, [type]);
    assert.equal(data.comments.get(id), tag);
    assert.deepEqual(data.assignments[0], { name: id, dbNumber });
  }
  const detectors = readDetectorCommunicationWorkbook(book);
  assert.equal(detectors.get('DET001').tag, 'AREA_01');
  assert.equal(detectors.get('DET002').cancelled, true);
  assert.equal(detectors.get('DET_O2_001').tag, 'AREA_O2_1');
  assert.equal(readEmo(book).get('EMO001'), 'STOP_A');
  assert.equal(readLau(book).get('LAU001').tag, 'LIGHT_A');
  assert.equal(readGECommunicationWorkbook(book).items.get('GE0001').tag, 'GAS_A_IO');
  assert.equal(readVGCommunicationWorkbook(book).items.get('PSG001').tag, 'VAC_A');
  assert.equal(readPTHTCommunicationWorkbook(book, 'pt').items.get('PT001').tag, 'PS_01_IO');
  for (const newline of ['\n', '\r\n']) {
    const udtSource = ['DATA_BLOCK DB 121', 'STRUCT', ' EMO001 : UDT 1; //old', 'END_STRUCT',
      'BEGIN', ' EMO001.ACT := FALSE;', 'END_DATA_BLOCK'].join(newline);
    const emo = parseUdtCommunicationData(book, 'EMO', ['EMO']);
    assert.equal(writeUdtComments(udtSource, emo.comments).text, udtSource.replace('//old', '//STOP_A'));
    const detSource = [' DET001 : STRUCT //active', ' END_STRUCT;', ' DET002 : STRUCT //unused', ' END_STRUCT;'].join(newline);
    assert.equal(writeDetComments(detSource, det.comments).text,
      detSource.replace('//active', '//AREA_01').replace('//unused', '//'));
    const network = id => ['NETWORK', 'TITLE =old', ' A DB5.DBX    0.0;', ' = L 0.5;', ' CALL FC 200 (',
      ...['G', 'Y', 'R', 'BUZZER'].map(signal => '  ' + signal + ' := DB4.DBX    1.0,'),
      '  LAU := DB201.' + id + ');'];
    const source = ['FUNCTION FC 201 : VOID', 'BEGIN', ...network('LAU001'), ...network('LAU002'), 'END_FUNCTION'].join(newline);
    const items = new Map([['LAU001', { description: 'LIGHT_A', addresses: { R: 'DB4.DBX    4.1', Y: 'DB4.DBX    4.2' } }]]);
    const output = processLau(source, readLau(book), items, { outputPoints: [{ signal: 'R' }, { signal: 'Y' }] });
    assert.equal(output.updated, 1);
    assert.equal(output.removed, 1);
    assert.ok(output.text.includes('LAU := DB201.LAU001);' + newline + 'END_FUNCTION'));
    assert.ok(!output.text.includes('LAU002'));
  }
  book.Sheets.EMO.F5.s = { font: { strike: true } };
  assert.equal(parseUdtCommunicationData(book, 'EMO', ['EMO']).comments.get('EMO001'), '');
  book.Sheets.EMO.C2 = { t: 's', v: 'PLC-Tagname' };
  assert.throws(() => parseUdtCommunicationData(book, 'EMO', ['EMO']), /PLC-Tagname/);
}

async function roundTrip(type, input) {
  const generated = generate(type, input);
  const book = read(await preserveStep7CommunicationFormatting(templates, generated, type));
  let formulas = 0;
  let rows = 0;
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    if (sheet.B2?.v !== 'IO-LIST-Tagname') continue;
    const original = step7.Sheets[name] || (name.startsWith('DET_O2_') ? step7.Sheets.DET_O2_01 : step7.Sheets.PT_TT);
    assert.deepEqual(sheet['!merges'], original['!merges']);
    assert.deepEqual(sheet['!cols'], original['!cols']);
    assert.deepEqual(sheet['!rows'], original['!rows']);
    const plcColumn = /^PLC[-_]Tagname$/.test(sheet.C2.v) ? 'C' : 'E';
    for (const [address, cell] of Object.entries(original)) {
      if (cell.f) {
        assert.equal(sheet[address]?.f, cell.f, name + '!' + address);
        formulas++;
      }
      if (!address.startsWith(plcColumn) || !/^\d+$/.test(address.slice(1)) || !cell.v) continue;
      const row = Number(address.slice(1));
      if (row < 3) continue;
      assert.equal(sheet['A' + row]?.v ?? '', sheet['B' + row]?.v ?? '', name + '!A' + row);
      if (step7.Sheets[name]) assert.equal(sheet[address]?.v, cell.v, name + '!' + address);
      rows++;
    }
  }
  assert.equal(book.Sheets.DET01.A4.v, 'AREA_01');
  assert.equal(book.Sheets.DET01.I4.v, 'AREA_01.ADJ');
  assert.equal(book.Sheets.DET01.G4.v, 'AREA_01'.length);
  assert.equal(book.Sheets.EMO.E4.v, 'GMS_GASRM_EMO_MASTER');
  assert.equal(book.Sheets.EMO.A5.v, 'STOP_A');
  assert.equal(book.Sheets['GC&VDB&VMB_1'].A4.v, 'GAS_A_IO');
  assert.equal(book.Sheets.PT_TT.A4.v, 'PS_01_IO');
  for (const [name, db, start] of [['DET_O2_01', 59, 1], ['DET_O2_02', 58, 81]]) {
    const oxygen = book.Sheets[name];
    assert.equal(oxygen['!ref'], 'A1:M1603');
    assert.equal(oxygen.E4.v, 'DET_O2_' + String(start).padStart(3, '0'));
    assert.equal(oxygen.F4.v, 'DB' + db + '-62');
    assert.equal(oxygen.J4.v, 'DB' + db + ',REAL82');
    assert.equal(oxygen.J1603.v, 'DB' + db + ',X5015.4');
    for (let i = 0; i < 80; i++) {
      const tag = start + i <= 81 ? 'AREA_O2_' + (start + i) : '';
      assert.equal(oxygen['A' + (4 + i)].v, tag);
      for (let j = 0; j < 20; j++) {
        const row = 4 + i * 20 + j;
        const label = oxygen['I' + row];
        const address = oxygen['J' + row];
        assert.ok(label.f && address.f && ![label, address].some(cell => cell.f.includes('#REF!') || cell.t === 'e'), name + '!' + row);
        if (j === 15 || j === 16) {
          const alarm = j - 15;
          assert.ok(label.f.endsWith('&$L$' + (19 + alarm)), name + '!I' + row);
          assert.equal(label.v, tag + '.ALM' + alarm);
          assert.equal(address.v, 'DB' + db + ',X' + ((i + 1) * 62 + 55) + '.' + alarm);
        }
        const originalLabel = step7.Sheets.DET_O2_01['I' + row].v;
        const plcName = step7.Sheets.DET_O2_01['E' + (4 + i)].v;
        assert.ok(originalLabel.startsWith(plcName + '.'));
        assert.equal(label.v, tag + originalLabel.slice(plcName.length), name + '!I' + row);
        assert.equal(address.v, step7.Sheets.DET_O2_01['J' + row].v.replace(/^DB59,/, 'DB' + db + ','), name + '!J' + row);
      }
    }
  }
  if (type === 'tia-1500h') {
    assert.equal(book.Sheets.PT_TT_02.A4.v, 'MORE_200_IO');
    assert.equal(book.Sheets.PT_TT_02.C4.v, 'PT201');
    assert.equal(book.Sheets.PT_TT_02.D4.v, 'DB172-54');
  }
  checkTools(book);
  console.log(type, rows, 'rows,', formulas, 'formulas, DB/FC OK');
}

async function run() {
  const withOxygen = points.concat(Array.from({ length: 80 }, (_, i) => point('DET', 'AREA_O2_' + (i + 2))));
  await roundTrip('step7-400h', withOxygen);
  await roundTrip('tia-1500h', withOxygen.concat(Array.from({ length: 200 }, (_, i) => point('PT', 'MORE_' + (i + 1), 'AI'))));
  const empty = generate('step7-400h', []);
  assert.equal(empty.Sheets.PT_TT.A4.v, '');
  assert.equal(empty.Sheets.PT_TT.B4.v, '');
  assert.equal(step7.Sheets.PT_TT.A4.v, 'PT001');
  const expanded = generate('step7-400h', [['LAU', 201], ['EMO', 101], ['UVIR', 11]].flatMap(([type, count]) =>
    Array.from({ length: count }, (_, i) => point(type, type + '_AREA_' + (i + 1)))));
  const overflow = read(await preserveStep7CommunicationFormatting(templates, expanded, 'step7-400h'));
  for (const [name, row, column, id, tag] of [
    ['LAU_2', 4, 'C', 'LAU201', 'LAU_AREA_201'],
    ['EMO_2', 5, 'E', 'EMO101', 'EMO_AREA_101'],
    ['UVIR_2', 4, 'E', 'UVIR11', 'UVIR_AREA_11'],
  ]) {
    const sheet = overflow.Sheets[name];
    const source = step7.Sheets[name.split('_')[0]];
    assert.deepEqual(sheet['!cols'], source['!cols']);
    assert.deepEqual(sheet['!merges'], source['!merges']);
    assert.deepEqual(sheet['A' + row].s, source['A' + row].s);
    assert.equal(sheet['A' + row].v, tag);
    assert.equal(sheet['B' + row].v, tag);
    assert.equal(sheet[column + row].v, id);
  }
  assert.equal(readEmo(overflow).get('EMO101'), 'EMO_AREA_101');
  assert.equal(readLau(overflow).get('LAU201').tag, 'LAU_AREA_201');
  step7.Sheets.EQ.A4 = { t: 's', v: 'occupied' };
  assert.throws(() => generate('step7-400h', points), /EQ!A4/);
}
run().catch(error => { console.error(error); process.exitCode = 1; });
