import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { readDetectorPanelTable } from '../src/export/tools/DetectorPanelTable';
import * as XLSX from 'xlsx-js-style';
import type { WiringSettings } from '../src/components/WiringDeviceConfig';
import { parseIODetails, type ImportedIODetail } from '../src/export/tools/IODetailParser';
import { planSignalCables } from '../src/export/tools/SignalCablePlan';
import { applySignalPreset, calculateSignalCable, defaultSignalCableOptions, parseSignalCable } from '../src/export/tools/SignalCableSizing';
import type { SignalCableOptions } from '../src/export/tools/SignalCableSizing';
import { appendSignalExamples, buildSignalSample, buildSignalWorkbooks, readSignalSample, signalSampleGroup, writeSignalWorkbook } from '../src/export/tools/SignalCableWorkbook';
import { generateDevicePoints } from '../src/export/tools/TagNameGenerator';
import { PRESET_DEVICE_TYPES } from '../src/types';
import type { DeviceTypeConfig } from '../src/types';
import { createTerminalMapping, createTerminalNumberLookup, readTerminalMapping, terminalRows, updateTerminalNumber } from '../src/components/signalCable/terminalMapping';
import { IO_DETAIL_COLUMNS as IO, IO_DETAIL_HEADERS, SIGNAL_CABLE_COLUMNS as C, SIGNAL_CABLE_HEADERS as HEADERS } from '../src/export/template/WorkbookTemplateContract';

const cabinet = 'RIO-Panel-03';
const doConnection: WiringSettings['doConnection'] = {
  mode: 'terminal-strip', groupCount: 2, presetVersion: 1,
  groups: [{ COM: '3', NC: '2', NO: '4' }, { COM: '6', NC: '7', NO: '5' }],
};
const ioOrder = ['DI', 'DO', 'AI', 'AO'];
const ioPrefix = { DI: 'X', DO: 'Y', AI: 'A', AO: 'B' };
const pointCounts = { DI: 32, DO: 32, AI: 16, AO: 8 };
const terminalNumber = createTerminalNumberLookup(createTerminalMapping(), pointCounts);
const columnWidths = [[C.sequence, 4], [C.number, 7], [C.cable, 12], [C.core, 10],
  [C.originTerminal, 12], [C.terminalNumber, 12], [C.destinationTerminal, 10], [C.remark, 16]];
const noteColumn = XLSX.utils.encode_col(C.remark);
const workbook = XLSX.utils.book_new();
type ExampleCases = Parameters<typeof appendSignalExamples>[2];
const exampleGroups = new Map<string, ExampleCases>();

function collectExamples(type: string, cases: ExampleCases) {
  const group = signalSampleGroup(type);
  const collected = exampleGroups.get(group) ?? [];
  for (const example of cases) collected.push({ ...example, label: `${type} | ${example.label}` });
  exampleGroups.set(group, collected);
}

function pointsFor(device: DeviceTypeConfig, config: DeviceTypeConfig, remark: string): ImportedIODetail[] {
  const id = device.name.replace(/\s+/g, '_') + '_001';
  const points = generateDevicePoints(id, config)
    .sort((a, b) => ioOrder.indexOf(a.ioType) - ioOrder.indexOf(b.ioType));
  if (device.name === 'LAU') points.push({ tagName: id + '_TEST', comment: '测试按钮', ioType: 'DI' });
  const nextPoint = { DI: 0, DO: 0, AI: 0, AO: 0 };
  return points.map((point, index) => ({
    sheetName: cabinet, cabinetName: cabinet, ioType: point.ioType, ioAddress: '',
    tagName: point.tagName, description: point.comment, equipmentId: id,
    equipmentType: device.name === 'LAU' && point.tagName.endsWith('_TEST') ? 'TEST' : device.name,
    remark, location: '', feature: point.isNC ? 'NC' : 'NO', device: '',
    row: index + 3, cancelled: false,
    terminalBase: 'T1S1' + ioPrefix[point.ioType] + String(nextPoint[point.ioType]++).padStart(point.ioType === 'DI' || point.ioType === 'DO' ? 2 : 1, '0'),
    relayBase: 'TB4-R' + (index + 1),
  }));
}

function plan(points: ImportedIODetail[], name: string, options: SignalCableOptions, mode = doConnection.mode, groupCount = doConnection.groupCount) {
  return planSignalCables(points, PRESET_DEVICE_TYPES, {
    section: 1, doConnection: { ...doConnection, mode, groupCount }, options: { [name]: options }, customNames: [],
  }, new Set());
}

for (const device of PRESET_DEVICE_TYPES) {
  const variants = [
    ...device.presetConfigs.map(preset => ({
      label: preset.name, remark: '预设：' + preset.name, config: applySignalPreset(device, preset),
    })),
    { label: device.onlyPT ? '仅 PT' : '默认配置', remark: '', config: device },
  ];
  const cases: Parameters<typeof appendSignalExamples>[2] = [];
  const defaults = defaultSignalCableOptions(device.name);
  if (device.name === 'Panel') {
    collectExamples(device.name, [{ label: '盘柜自身报警，生产拉线流程跳过', devices: [] }]);
    continue;
  }
  for (const variant of variants) {
    const points = pointsFor(device, variant.config, variant.remark);
    const sizing = calculateSignalCable(variant.config, defaults);
    const modes = sizing.do ? ['terminal-strip', 'relay-base'] as const : ['terminal-strip'] as const;
    const diChoices = device.name !== 'EMO' && sizing.di > 1 ? [false, true] : [false];
    const doChoices = device.name !== 'LAU' && sizing.do > 1 ? [false, true] : [defaults.doCommonTerminal];
    for (const mode of modes) {
      for (const di of diChoices) {
        for (const sharedDO of doChoices) {
          const options = { ...defaults, diCommonTerminal: di, doCommonTerminal: sharedDO };
          const label = [variant.label, sizing.do && (mode === 'relay-base' ? '继电器底座' : '外引端子'),
            sizing.di > 1 && (di ? 'DI 共用' : 'DI 独立'),
            sizing.do > 1 && (sharedDO ? 'DO 共用' : 'DO 独立')].filter(Boolean).join(' | ');
          const isDefault = !variant.remark && mode === doConnection.mode
            && (sizing.di <= 1 || di === defaults.diCommonTerminal)
            && (sizing.do <= 1 || sharedDO === defaults.doCommonTerminal);
          const add = (title: string, settings: SignalCableOptions) => {
            const result = plan(points, device.name, settings, mode);
            assert.equal(result.issues.length, 0, JSON.stringify({ title, issues: result.issues }));
            assert.ok(result.devices.length);
            if (mode === 'relay-base') assert.deepEqual(plan(points, device.name, settings, mode, 1), result);
            cases.push({ label: title, devices: result.devices });
          };
          const fourWire = sizing.analogInputs.some(input => input.mode === 'four-wire');
          add(label + (isDefault ? '（默认）' : '') + (fourWire ? ' | AI 独立 0V（四芯）' : ''), options);
          if (fourWire) {
            add(label + ' | AI 取消独立 0V（三芯）', { ...options,
              analog: Object.fromEntries(sizing.analogInputs.map(({ suffix }) => [suffix, 'powered'])) });
            add(label + ' | 两线制变送器', { ...options, analog: Object.fromEntries(sizing.analogInputs.map(({ suffix }) => [suffix, 'loop'])) });
          }
          if (device.name === 'LAU' && sizing.minimum === 4) {
            add(label + ' | 5 芯手填线型', { ...options, usedCable: [{ type: 'KVVR', cores: 5, section: 1 }] });
          }
        }
      }
    }
  }
  if (device.name === 'DET') {
    const result = plan(pointsFor(device, device, '带裂解器'), device.name, { ...defaults, separateCrackerPower: true });
    assert.deepEqual(result.issues, []);
    assert.equal(result.devices[1]?.presetName, '热裂解供电');
    cases.push({ label: '热裂解器单独供电', devices: result.devices });
  }
  collectExamples(device.name, cases);
}

for (const [group, cases] of exampleGroups) appendSignalExamples(workbook, group, cases, terminalNumber);
const readback = readSignalSample(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
assert.equal(readback.SheetNames.length, exampleGroups.size);
let examples = 0;
for (const name of readback.SheetNames) {
  const sheet = readback.Sheets[name];
  for (const [column, width] of columnWidths) {
    assert.ok(Math.abs((sheet['!cols']?.[column].wch ?? 0) - width) < 0.1);
  }
  const headings = sheet['!merges']!.filter(merge => merge.s.r >= 2 && merge.s.c === 0 && merge.e.c === C.remark);
  const labels = headings.map(({ s }) => String(sheet[XLSX.utils.encode_cell(s)].v));
  examples += labels.length;
  assert.equal(new Set(labels).size, labels.length);
  assert.ok(labels.every(label => !/底座\s*[12]组/.test(label)));
  for (const type of new Set(labels.map(label => label.split(' | ')[0]))) {
    if (type !== 'Panel') assert.equal(labels.filter(label => label.startsWith(type + ' | ') && label.includes('（默认）')).length, 1, type);
  }
  if (name === 'EMO') assert.ok(labels.every(label => !label.includes('共用')));
}

function cells(name: string, column: string) {
  const sheet = readback.Sheets[signalSampleGroup(name).replaceAll('/', '_')];
  const matches: XLSX.CellObject[] = [];
  let inExample = false;
  const range = XLSX.utils.decode_range(sheet['!ref']!);
  for (let row = 3; row <= range.e.r + 1; row++) {
    const heading = sheet['A' + row]?.v;
    if (typeof heading === 'string' && heading.includes(' | ')) inExample = heading.startsWith(name + ' | ');
    if (inExample && sheet[column + row]) matches.push(sheet[column + row]);
  }
  return matches;
}
assert.ok(cells('LAU', noteColumn).some(cell => cell.f?.includes('&"3"') && String(cell.v).includes(':3')));
assert.ok(cells('VDB', noteColumn).some(cell => cell.f?.includes('柜内短接') && cell.f.includes('&"-"')));
assert.ok(cells('VDB', noteColumn).some(cell => cell.f?.includes('柜内短接') && cell.f.includes('&"3"')));
const remarkSeparator = '&"\n"&';
const multilineRemarks = [...cells('LAU', noteColumn), ...cells('VDB', noteColumn)].filter(cell => String(cell.v).includes('\n'));
assert.ok(multilineRemarks.length > 0);
for (const remark of multilineRemarks) {
  const lines = String(remark.v).split('\n');
  assert.ok(lines.every(line => line.trim()));
  assert.equal(remark.f!.split(remarkSeparator).length, lines.length);
  assert.ok(!remark.f!.includes('CHAR(10)'));
  if (typeof DOMParser !== 'undefined') assert.equal(remark.s?.alignment?.wrapText, true);
}
assert.ok(cells('PT', 'J').some(cell => String(cell.v).endsWith(' 0V')));
assert.equal(cells('PT', 'A').filter(cell => typeof cell.v === 'string' && cell.v.includes('（默认）')).length, 1);
assert.ok(cells('SEI', 'J').some(cell => cell.v === 'X10:1:24V'));
assert.ok(cells('SEI', 'J').some(cell => cell.v === 'X11:1:0V'));
assert.ok(cells('SEI', 'J').every(cell => !/^T.* (24V|0V)$/.test(String(cell.v))));
const sei = PRESET_DEVICE_TYPES.find(device => device.name === 'SEI')!;
for (const preset of sei.presetConfigs) {
  const config = applySignalPreset(sei, preset);
  const points = pointsFor(sei, config, '预设：' + preset.name).map(point => ({ ...point, equipmentType: 'EQ' }));
  const defaults = defaultSignalCableOptions(sei.name);
  assert.equal(calculateSignalCable(config, defaults).wireType, `KVVR ${preset.diPoints * 2 + 2}*1mm² + KVVRP 2*1mm²`);
  const result = plan(points, sei.name, { ...defaults, analog: { PV: 'loop' },
    usedCable: [{ type: 'KVVR', cores: 12, section: 1 }, { type: 'KVVRP', cores: 4, section: 1 }] });
  assert.deepEqual(result.issues, []);
  const device = result.devices[0];
  const ai = device.cores.filter(core => core.key.startsWith('AI:'));
  assert.deepEqual(ai.map(core => core.label), ['+', '-']);
  assert.ok(ai.every(core => device.segments[core.segment].type === 'KVVRP'));
  const supply = device.cores.filter(core => core.key.startsWith('supply:'));
  assert.deepEqual(supply.map(core => core.terminal), ['X10:1:24V', 'X11:1:0V']);
  assert.ok(supply.every(core => device.segments[core.segment].type === 'KVVR'));
  assert.equal(device.cores.indexOf(supply[0]), preset.diPoints * 2);
}

const emo = PRESET_DEVICE_TYPES.find(device => device.name === 'EMO')!;
const blocked = plan(pointsFor(emo, emo, ''), emo.name, {
  ...defaultSignalCableOptions(emo.name), diCommonTerminal: true,
  usedCable: [{ type: 'KVVR', cores: 3, section: 1 }],
});
assert.equal(blocked.issues.length, 1);
for (const name of ['VDB', 'VMB', 'VDP']) {
  assert.ok(cells(name, 'J').every(cell => !/(?: |:)(24V|0V)$/.test(String(cell.v))));
  const device = PRESET_DEVICE_TYPES.find(item => item.name === name)!;
  const sizing = calculateSignalCable(device, defaultSignalCableOptions(name));
  const result = plan(pointsFor(device, device, ''), name, {
    ...defaultSignalCableOptions(name), analog: Object.fromEntries(sizing.analogInputs.map(({ suffix }) => [suffix, 'loop'])),
    usedCable: [{ type: 'KVVR', cores: sizing.di * 2 + sizing.do * 2 + 2, section: 1 },
      { type: 'KVVRP', cores: sizing.ai * 2, section: 1 }],
  });
  assert.deepEqual(result.issues, []);
  const planned = result.devices[0];
  const ai = planned.cores.filter(core => core.key.startsWith('AI:'));
  assert.ok(ai.length > 0);
  assert.deepEqual(ai.map(core => core.label), sizing.analogInputs.flatMap(() => ['+', '-']));
  assert.ok(ai.every(core => planned.segments[core.segment].type === 'KVVRP'));
}
const vmp = PRESET_DEVICE_TYPES.find(device => device.name === 'VMP')!;
const vmpOptions = defaultSignalCableOptions(vmp.name);
const vmpPoints = pointsFor(vmp, vmp, '');
const powered = plan(vmpPoints, vmp.name, { ...vmpOptions, analog: { HPT: 'loop' },
  usedCable: [{ type: 'KVVRP', cores: 2, section: 1 }, { type: 'KVVRP', cores: 4, section: 1 }] });
assert.deepEqual(powered.issues, []);
assert.deepEqual(powered.devices[0].cores.map(core => [core.label, core.segment]), [['24V', 1], ['+', 1], ['-', 1]]);
const insufficient = plan(vmpPoints, vmp.name, { ...vmpOptions,
  usedCable: [{ type: 'KVVRP', cores: 2, section: 1 }, { type: 'KVVR', cores: 1, section: 1 }] });
assert.equal(insufficient.issues.length, 1);
const dryContact = vmp.presetConfigs.find(preset => preset.configType === 'dry-contact')!;
const asValve = applySignalPreset(vmp, dryContact);
const valveResult = plan(pointsFor(vmp, asValve, dryContact.name), vmp.name, vmpOptions);
assert.deepEqual(valveResult.issues, []);
assert.deepEqual(valveResult.devices[0].cores.filter(core => core.key.startsWith('AI:')).map(core => core.label), ['+', '-']);
const multiPT: DeviceTypeConfig = {
  ...PRESET_DEVICE_TYPES.find(device => device.name === 'PT')!,
  customPoints: ['PT1', 'PT2'].map(tagName => ({ tagName, ioType: 'AI', comment: '' })),
};
const multiPoints = pointsFor(multiPT, multiPT, '');
const multiSizing = calculateSignalCable(multiPT, defaultSignalCableOptions(multiPT.name));
assert.ok(multiPoints.length > 1);
assert.equal(multiSizing.minimum, multiPoints.length * 4);
assert.ok(multiSizing.analogInputs.every(input => input.mode === 'four-wire'));
const multiResult = planSignalCables(multiPoints, [multiPT], {
  section: 1, doConnection, customNames: [], options: { [multiPT.name]: {
    ...defaultSignalCableOptions(multiPT.name), analog: { PT1: 'powered' },
    usedCable: [{ type: 'KVVRP', cores: multiSizing.minimum + 1, section: 1 }],
  } },
}, new Set());
assert.deepEqual(multiResult.issues, []);
assert.deepEqual(multiResult.devices[0].cores.filter(core => core.terminal.endsWith(' 0V')).map(core => core.suffix), ['_PT2']);
const manualPT: SignalCableOptions = { ...defaultSignalCableOptions('PT'), analog: { PT2: 'four-wire' } };
assert.equal(calculateSignalCable(multiPT, manualPT).minimum, multiSizing.minimum);
assert.ok(calculateSignalCable(multiPT, {
  ...manualPT, usedCable: [{ type: 'KVVRP', cores: multiSizing.minimum - 1, section: 1 }],
}).cableError);
const mixedPT = planSignalCables(multiPoints, [multiPT], {
  section: 1, doConnection, customNames: [], options: { PT: {
    ...manualPT, analog: { ...manualPT.analog, PT1: 'loop' },
    usedCable: [{ type: 'KVVR', cores: 2, section: 1 }, { type: 'KVVRP', cores: 4, section: 1 }],
  } },
}, new Set());
assert.deepEqual(mixedPT.issues, []);
assert.deepEqual(mixedPT.devices[0].cores.map(core => [core.suffix, core.label, core.segment]), [
  ['_PT2', '24V', 0], ['_PT2', '0V', 0],
  ['_PT1', '24V', 1], ['_PT1', '+', 1],
  ['_PT2', '+', 1], ['_PT2', '-', 1],
]);
assert.equal(multiResult.devices[0].cores.filter(core => core.terminal.endsWith(' 24V')).length, multiPoints.length);
const vdb = PRESET_DEVICE_TYPES.find(device => device.name === 'VDB')!;
const options = { ...defaultSignalCableOptions(vdb.name), doCommonTerminal: true };
const devices = plan(pointsFor(vdb, vdb, ''), vdb.name, options, 'relay-base').devices;
assert.ok(devices[0].cores.some(core => core.bridgeTerminal));
assert.ok(cells('LAU', 'K').some(cell => cell.v === 'TB1-2'));
assert.equal(terminalNumber('AI', ' t1s1a0 24v '), 'TB1-1');
assert.equal(terminalNumber('AI', 'T1S1A0 −'), 'TB1-3');
assert.equal(terminalNumber('AO', 'T1S1B0+'), 'TB1-2');
assert.equal(terminalNumber('DI', 'T1S2X00+'), 'TB2-1');
assert.equal(terminalNumber('DI', 'T1S2X31-'), 'TB2-64');
assert.equal(terminalNumber('DI', 'T1S2X32-'), '');
assert.equal(terminalNumber('DO', 'T1S2X00+'), '');
assert.equal(terminalNumber('DO', 'T1S12Y02-'), 'TB12-6');
assert.equal(terminalNumber('AI', 'T1S2A0 0V'), 'TB2-4');
assert.equal(terminalNumber('AO', 'Ｔ１Ｓ２Ｂ０ −'), 'TB2-3');
assert.equal(terminalNumber('DI', 'T1S0X00+'), '');
const oldConfig = createTerminalMapping();
oldConfig.profiles.DI.io[0].prefix = 'T8S3X';
oldConfig.profiles.DI.tb[0].prefix = 'TB02-';
const restored = readTerminalMapping(JSON.stringify(oldConfig));
assert.equal(terminalRows(restored, 'DI', 2)[2].io, 'T1S1X01+');
assert.equal(createTerminalNumberLookup(restored, pointCounts)('DI', 'T1S2X01+'), 'TB03-3');
const customMapping = updateTerminalNumber(createTerminalMapping(), 'DI', 0, 'TB-X-09')!;
const customNumbers = createTerminalNumberLookup(customMapping, pointCounts);
const exportedSample = buildSignalSample(devices, undefined, terminalNumber);
const directSample = exportedSample.Sheets[exportedSample.SheetNames[0]];
assert.equal(directSample.K2.v, HEADERS[C.terminalNumber]);
assert.equal(directSample['!merges']!.map(XLSX.utils.encode_range)[0], 'A1:M1');
const directFinal = buildSignalWorkbooks(devices, exportedSample, undefined, (kind, label) => {
  if (kind === 'DO') throw new Error('DO 直连行不应查询 TB 编号');
  return customNumbers(kind, label);
}).Sheets[cabinet];
for (const [index, core] of devices[0].cores.entries()) {
  const row = index + 3;
  if (core.key.startsWith('DO:')) {
    assert.equal(directSample['K' + row].v, '');
    assert.equal(directFinal['K' + row].v, '');
  }
  if (core.terminal === 'T1S1X00+') {
    assert.equal(directSample['K' + row].v, 'TB1-1');
    assert.equal(directFinal['K' + row].v, 'TB-X-09');
  }
}
const vdbExternal = plan(pointsFor(vdb, vdb, ''), vdb.name, options).devices;
const externalSample = buildSignalSample(vdbExternal, undefined, terminalNumber);
const externalFinal = buildSignalWorkbooks(vdbExternal, externalSample, undefined, terminalNumber).Sheets[cabinet];
const doRows = vdbExternal[0].cores.flatMap((core, index) => core.key.startsWith('DO:') ? [index + 3] : []);
assert.ok(doRows.length > 1);
for (const row of doRows) {
  assert.ok(externalFinal['K' + row].v);
  assert.equal(externalFinal['K' + row].v, terminalNumber('DO', externalFinal['J' + row].v));
}
const revised = readSignalSample(XLSX.write(buildSignalSample(devices), { type: 'array', bookType: 'xlsx' }));
const completed = readSignalSample(XLSX.write(buildSignalWorkbooks(devices, revised), { type: 'array', bookType: 'xlsx' }));
assert.deepEqual(completed.SheetNames, ['表格说明', cabinet]);
assert.equal(completed.Sheets['表格说明'].B2.v, '线号说明');
assert.equal(completed.Sheets['表格说明'].B16.v, '信号拉线表 · 表格说明');
assert.ok(!revised.SheetNames.includes('表格说明'));
const final = completed.Sheets[cabinet];
for (const [column, width] of columnWidths) {
  assert.ok(Math.abs((final['!cols']?.[column].wch ?? 0) - width) < 0.1);
}
assert.equal(final.A1.v, cabinet + ' 信号拉线表');
assert.equal(final.B3.v, '03R001');
assert.match(final.B3.f, /\$A\$1.*&"R"&TEXT\(A3,"000"\)/);
if (typeof DOMParser !== 'undefined') {
  assert.equal(final.A1.s.font.sz, 26);
  assert.equal(final['!rows']?.[0].hpt, 40);
  assert.equal(final.B2.s.font.sz, 8);
  assert.equal(final.B3.s.font.sz, 8);
  for (const [cell, value] of Object.entries(final)) {
    if (cell.startsWith('!')) continue;
    assert.equal(value.s?.alignment?.wrapText === true, /^M\d+$/.test(cell) && Number(cell.slice(1)) >= 3, cell);
  }
}
assert.ok(final['!merges']!.some(merge => merge.s.c === C.remark && merge.e.r > merge.s.r));
const bridgeRemark = Object.values(final).find(cell => cell?.f?.includes('柜内短接'));
assert.ok(bridgeRemark?.f?.includes(remarkSeparator));
assert.ok(!String(bridgeRemark.v).endsWith('\n'));

const alarm = PRESET_DEVICE_TYPES.find(device => device.name === 'Alarm')!;
const power = PRESET_DEVICE_TYPES.find(device => device.name === 'Power')!;
const alarmDevice = plan(pointsFor(alarm, alarm, ''), alarm.name, defaultSignalCableOptions(alarm.name)).devices[0];
const powerDevice = plan(pointsFor(power, power, ''), power.name, defaultSignalCableOptions(power.name)).devices[0];
const secondCabinet = 'RIO-Panel-12';
const groupedDevices = [{ ...powerDevice, cabinet: secondCabinet, prefix: '12' }, alarmDevice];
const grouped = readSignalSample(XLSX.write(buildSignalSample(groupedDevices), { type: 'array', bookType: 'xlsx' }));
assert.deepEqual(grouped.SheetNames, ['Alarm']);
const powerRow = 3;
const alarmRow = powerRow + powerDevice.cores.length;
assert.equal(grouped.Sheets.Alarm.B3.v, '12R001');
assert.match(grouped.Sheets.Alarm['B' + alarmRow].f, new RegExp('F' + alarmRow));
grouped.Sheets.Alarm.L3 = { t: 's', v: 'Power-X1' };
grouped.Sheets.Alarm['L' + alarmRow] = { t: 's', v: '', f: `C${alarmRow}&"-Alarm-X1"` };
const groupedFinal = buildSignalWorkbooks(groupedDevices, grouped);
assert.equal(groupedFinal.Sheets[secondCabinet].L3.v, 'Power-X1');
assert.equal(groupedFinal.Sheets[cabinet].L3.f, 'C3&"-Alarm-X1"');
grouped.Sheets.Alarm['L' + alarmRow].f = 'C3';
assert.throws(() => buildSignalWorkbooks(groupedDevices, grouped), /样表公式引用 C3/);

const [alarmWithOtherChannel] = plan(pointsFor(alarm, alarm, '').map(point => ({ ...point,
  equipmentId: point.equipmentId + '_2', tagName: point.tagName.replace(point.equipmentId, point.equipmentId + '_2'),
  terminalBase: 'T1S1X03',
})), alarm.name, defaultSignalCableOptions(alarm.name)).devices;
const reusedDevices = [alarmDevice, alarmWithOtherChannel];
const reusedSample = buildSignalSample(reusedDevices, undefined, terminalNumber);
reusedSample.Sheets.Alarm.K3.v = '旧样表中的编号';
const reusedFinal = buildSignalWorkbooks(reusedDevices, reusedSample, undefined, terminalNumber).Sheets[cabinet];
assert.equal(reusedFinal.K3.v, 'TB1-1');
assert.equal(reusedFinal['K' + (3 + alarmDevice.cores.length)].v, 'TB1-7');

// 跨站用整柜槽位计算，不能按拉线设备、点位数或样表第一台设备推算。
const stationBook = XLSX.utils.book_new();
function stationRow(stationSlot: string, terminal: string, id = '') {
  const row: string[] = [];
  row[IO.stationSlot.index] = stationSlot;
  row[IO.panelWireNegative.index] = terminal;
  row[IO.ioType.index] = terminal.includes('Y') ? 'DO' : 'DI';
  row[IO.ioAddress.index] = terminal.includes('Y') ? 'Q0.0' : 'I0.0';
  row[IO.tagName.index] = id;
  row[IO.equipment.index] = id ? alarm.name : '';
  row[IO.equipmentId.index] = id;
  return row;
}
XLSX.utils.book_append_sheet(stationBook, XLSX.utils.aoa_to_sheet([IO_DETAIL_HEADERS,
  stationRow('T2S1', 'T2S1X00', 'AL001'), stationRow('T1S8', 'T1S8X00', 'AL002'),
  stationRow('T1S2', 'T1S2X03', 'AL003'), stationRow('T1S1', 'T1S1X00', 'AL004'),
  stationRow('T2S4', 'T2S4Y00-'), stationRow('', 'T3S1X00', 'AL005'),
]), cabinet + '_IO');
XLSX.utils.book_append_sheet(stationBook, XLSX.utils.aoa_to_sheet([IO_DETAIL_HEADERS,
  stationRow('T1S3', 'T1S3Y00-'), stationRow('T2S1', 'T2S1X00', 'AL006'),
]), secondCabinet);
const imported = parseIODetails(XLSX.read(XLSX.write(stationBook, { type: 'buffer', bookType: 'xlsx' }), { cellStyles: true }));
const shifted = updateTerminalNumber(createTerminalMapping(), 'DI', 0, 'TB2')!;
const lookup = createTerminalNumberLookup(shifted, pointCounts, imported.terminalStationOffsets);
assert.equal(lookup('DI', 'T1S1X00+', cabinet), 'TB2-1');
assert.equal(lookup('DI', 'T1S8X00+', cabinet), 'TB9-1');
assert.equal(lookup('DI', 'T2S1X00+', cabinet), 'TB10-1');
assert.equal(lookup('DI', 'T3S1X00+', cabinet), 'TB14-1');
assert.equal(lookup('DI', 'T2S1X00+', secondCabinet), 'TB5-1');
const across = plan(imported.details, alarm.name, defaultSignalCableOptions(alarm.name));
assert.deepEqual(across.issues, []);
const acrossSample = buildSignalSample(across.devices, undefined, lookup);
assert.equal(acrossSample.Sheets.Alarm.K3.v, 'TB10-1');
const acrossFinal = buildSignalWorkbooks(across.devices, acrossSample, undefined, lookup);
const writtenAcross = readSignalSample(XLSX.write(acrossFinal, { type: 'array', bookType: 'xlsx' }));
assert.deepEqual([3, 5, 7, 9, 11].map(row => writtenAcross.Sheets[cabinet]['K' + row].v),
  ['TB10-1', 'TB9-1', 'TB3-7', 'TB2-1', 'TB14-1']);
assert.equal(writtenAcross.Sheets[secondCabinet].K4.v, 'TB5-2');

const legacy = XLSX.utils.book_new();
for (const device of groupedDevices) {
  const sample = buildSignalSample([device]).Sheets.Alarm;
  for (let r = 0; r < device.cores.length + 2; r++) {
    sample[XLSX.utils.encode_cell({ r, c: C.terminalNumber })] = sample[XLSX.utils.encode_cell({ r, c: C.destinationTerminal })];
    sample[XLSX.utils.encode_cell({ r, c: C.destinationTerminal })] = sample[XLSX.utils.encode_cell({ r, c: C.remark })];
  }
  sample['!ref'] = `A1:L${device.cores.length + 2}`;
  sample['!merges']![0] = XLSX.utils.decode_range('A1:L1');
  sample.A1.v = `${device.cabinet} 信号拉线样表 · ${device.type}`;
  sample.B3.f = `"${device.prefix}R"&TEXT(A3,"000")`;
  sample.K3 = { t: 's', v: device.type + '-X1' };
  sample.L3 = { t: 's', v: '', f: '$K$3&"-"&L$2' };
  XLSX.utils.book_append_sheet(legacy, sample, device.type);
}
const legacyFinal = buildSignalWorkbooks(groupedDevices, legacy, undefined, terminalNumber);

// 原配置不足时仍需先收集备注组，且不同组不能相互套用修订样表。
function verifyRemarkCables() {
  const vmb = PRESET_DEVICE_TYPES.find(device => device.name === 'VMB')!;
  const dry = applySignalPreset(vmb, vmb.presetConfigs.find(preset => preset.configType === 'dry-contact')!);
  const base = { ...dry, inputValves: 1, outputValves: 6 };
  const points = (id: string, outputValves: number, remark: string) =>
    pointsFor(base, { ...base, outputValves }, remark).map(point => ({
      ...point, equipmentId: id, tagName: point.tagName.replace(point.equipmentId, id),
    }));
  const input = [...points('VMB001', 6, '1进6出'), ...points('VMB002', 8, '1进8出'),
    ...points('VMB003', 8, '1进8出、说明'), ...points('VMB004', 6, '普通备注')];
  const options = { ...defaultSignalCableOptions('VMB'), usedCable: parseSignalCable('KVVR 26*1 + KVVRP 2*1')! };
  const settings = { section: 1, doConnection, customNames: [], options: { VMB: options } };
  const initial = planSignalCables(input, [base], settings, new Set(), undefined, new Map());
  assert.deepEqual(initial.issues, []);
  assert.equal(initial.remarkGroups.size, 1);
  const [group] = initial.remarkGroups.values();
  assert.deepEqual(group.ids, ['VMB002', 'VMB003']);
  assert.ok(calculateSignalCable(group.effective, group.inherited).cableError);
  const confirmed = new Map([[group.key, parseSignalCable('KVVR 16*1 + KVVR 16*1 + KVVRP 2*1')!]]);
  const result = planSignalCables(input, [base], settings, new Set(), undefined, confirmed);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.devices.map(device => device.cores.length), [28, 34, 34, 28]);
  const sample = readSignalSample(XLSX.write(buildSignalSample(result.devices), { type: 'array', bookType: 'xlsx' }));
  sample.Sheets[sample.SheetNames[0]].L31 = { t: 's', v: 'VMB-8' };
  const final = buildSignalWorkbooks(result.devices, sample).Sheets[cabinet];
  assert.deepEqual([final.L31.v, final.L65.v], ['VMB-8', 'VMB-8']);
  assert.notEqual(final.L99?.v, 'VMB-8');
  const lau = PRESET_DEVICE_TYPES.find(device => device.name === 'LAU')!;
  const lamp = planSignalCables(pointsFor(lau, lau, '带测试按钮'), PRESET_DEVICE_TYPES, settings, new Set(), undefined, new Map());
  assert.equal(lamp.remarkGroups.size, 0);
  assert.deepEqual(lamp.devices.map(device => device.type), ['LAU', 'TEST']);
}
verifyRemarkCables();
assert.equal(legacyFinal.Sheets[secondCabinet].L3.v, 'Power-X1');
assert.equal(legacyFinal.Sheets[cabinet].L3.v, 'Alarm-X1');
assert.equal(legacyFinal.Sheets[cabinet].M3.f, '$L$3&"-"&M$2');
assert.equal(legacyFinal.Sheets[cabinet].K3.v, terminalNumber('DI', legacyFinal.Sheets[cabinet].J3.v));

const detector = PRESET_DEVICE_TYPES.find(device => device.name === 'DET')!;
const detectorOptions = { ...defaultSignalCableOptions(detector.name), useDetectorPanel: true, separateCrackerPower: true };
const fixture = XLSX.utils.book_new();
const panelFixture = XLSX.utils.aoa_to_sheet([
  ['侦测器面板/箱体', '说明', '位置', '设备名称'],
  ...Array.from({ length: 11 }, (_, index) => {
    const name = 'DET_' + String(index + 1).padStart(3, '0');
    return [['DET-PANEL-' + (index + 1), '', '', name], ['', '', '', name + '_裂解器']];
  }).flat(),
]);
panelFixture['!merges'] = [XLSX.utils.decode_range('A2:A3')];
panelFixture['!rows'] = [{ hpt: 25 }];
panelFixture['!cols'] = [{ wch: 25 }, { wch: 10 }, { wch: 10 }, { wch: 22 }];
panelFixture.A1.s = { font: { name: 'Arial', bold: true }, alignment: { horizontal: 'center' }, border: { bottom: { style: 'thin' } } };
XLSX.utils.book_append_sheet(fixture, panelFixture, '侦测器面板详细表');
const panelBytes = XLSX.write(fixture, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
const panel = readDetectorPanelTable(panelBytes);
assert.deepEqual(panel.columns, { panel: 0, device: 3 });
const readPanelRows = (rows: string[][]) => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), '面板清单');
  return readDetectorPanelTable(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }));
};
assert.throws(() => readPanelRows([['设备名称']]), /首行缺少「侦测器面板\/箱体」/);
assert.throws(() => readPanelRows([['设备名称', '侦测器面板/箱体', '设备名称']]), /表头重复（A、C 列）/);
const instructions = completed.Sheets['表格说明'];
assert.equal(instructions.C4.v, '');
assert.equal(instructions.B4.v, 'RIO盘编号');
assert.deepEqual(instructions['!merges']!.slice(0, 3).map(XLSX.utils.encode_range), ['B2:G2', 'B4:C4', 'E4:G4']);
const detectorPoints = Array.from(panel.crackers).slice(0, 11).flatMap(id =>
  pointsFor(detector, detector, '').map(point => ({
    ...point, equipmentId: id, tagName: id + point.tagName.slice(point.equipmentId.length),
  })));
assert.equal(detectorPoints.length, 11);
const detectorSettings = { section: 1, doConnection, customNames: [], options: { DET: detectorOptions } };
const optionalSettings = { ...detectorSettings, options: { DET: { ...detectorOptions, useDetectorPanel: false } } };
const markedPoints = detectorPoints.slice(0, 1).map(point => ({ ...point, remark: '带裂解器' }));
const optionalPlan = planSignalCables(markedPoints, [detector], optionalSettings, new Set());
assert.deepEqual(optionalPlan.issues, []);
assert.equal(optionalPlan.devices.length, 2);
const optionalSample = buildSignalSample(optionalPlan.devices);
const optionalFinal = buildSignalWorkbooks(optionalPlan.devices, optionalSample);
assert.deepEqual(optionalFinal.SheetNames, ['表格说明', cabinet]);
assert.equal(optionalFinal.Sheets[cabinet].G3.f, 'C3');
assert.match(optionalFinal.Sheets[cabinet].J6.v, / 0V$/);
assert.equal(optionalFinal.Sheets[cabinet].G7.f, 'C7');
const legacyNumberSample = buildSignalSample(optionalPlan.devices);
legacyNumberSample.Sheets[legacyNumberSample.SheetNames[0]].B3.f = '"03R"&TEXT(A3,"000")';
assert.equal(buildSignalWorkbooks(optionalPlan.devices, legacyNumberSample).Sheets[cabinet].B3.f, optionalFinal.Sheets[cabinet].B3.f);
const invalidFormulaSample = buildSignalSample(optionalPlan.devices);
const invalidFormulaSheet = invalidFormulaSample.SheetNames[0];
invalidFormulaSample.Sheets[invalidFormulaSheet].G3.f = "'其他工作表'!A1";
assert.throws(() => buildSignalWorkbooks(optionalPlan.devices, invalidFormulaSample), (error: Error) => {
  assert.ok(error.message.includes(`样表「${invalidFormulaSheet}」!G3（终点`));
  assert.ok(error.message.includes(`目标盘柜「${cabinet}」!G3，设备「${optionalPlan.devices[0].id}」`));
  assert.ok(error.message.includes('样表修订公式只支持本设备组内的引用'));
  assert.ok(error.message.includes("原公式：='其他工作表'!A1"));
  return true;
});
const optionalWithPanel = planSignalCables(detectorPoints.slice(0, 1), [detector], optionalSettings, new Set(), panel);
assert.equal(optionalWithPanel.devices.length, 2);
assert.ok(optionalWithPanel.devices.every(device => !device.panelDestination));
assert.equal(planSignalCables(detectorPoints, [detector], detectorSettings, new Set()).issues[0].entries.length, 11);
const detectorPlan = planSignalCables(detectorPoints, [detector], detectorSettings, new Set(), panel);
assert.deepEqual(detectorPlan.issues, []);
assert.deepEqual(detectorPlan.warnings, []);
assert.equal(detectorPlan.devices.length, 22);
for (let index = 0; index < 11; index++) {
  const primary = detectorPlan.devices[index * 2];
  const power = detectorPlan.devices[index * 2 + 1];
  assert.equal(power.id, primary.id + '_TC');
  assert.equal(power.cable, 'KVVR 2*1mm²');
  assert.deepEqual(power.cores.map(core => core.terminal), [`X10:${index + 1}:24V`, `X11:${index + 1}:0V`]);
  assert.equal(power.panelDestination, primary.panelDestination);
}
const detectorSample = readSignalSample(XLSX.write(buildSignalSample(detectorPlan.devices, panel), { type: 'array', bookType: 'xlsx' }));
const detectorFinal = readSignalSample(XLSX.write(buildSignalWorkbooks(detectorPlan.devices, detectorSample, panel), { type: 'array', bookType: 'xlsx' }));
const reorderedPanel = readPanelRows([
  ['说明', '设备名称', '', '', '侦测器面板／箱体'],
  ['', detectorPoints[0].equipmentId, '', '', 'DET-PANEL-01'],
  ['', detectorPoints[0].equipmentId + '裂解器'],
]);
assert.deepEqual(reorderedPanel.columns, { panel: 4, device: 1 });
const reorderedPlan = planSignalCables(detectorPoints.slice(0, 1), [detector], detectorSettings, new Set(), reorderedPanel);
assert.deepEqual(reorderedPlan.issues, []);
assert.equal(reorderedPlan.devices.length, 2);
const reorderedSample = buildSignalSample(reorderedPlan.devices, reorderedPanel);
const reorderedFinal = readSignalSample(XLSX.write(buildSignalWorkbooks(reorderedPlan.devices, reorderedSample, reorderedPanel),
  { type: 'array', bookType: 'xlsx' }));
assert.match(reorderedFinal.Sheets[cabinet].G3.f, /\$E\$2.*\$B\$2/);
assert.equal(reorderedFinal.Sheets[cabinet].G3.v, 'DET-PANEL-01');
assert.deepEqual(detectorFinal.SheetNames, ['表格说明', '侦测器面板详细表', cabinet]);
assert.match(detectorFinal.Sheets[cabinet].G3.f, /MATCH.*侦测器面板详细表/);
assert.match(detectorFinal.Sheets[cabinet].G3.f, /LOOKUP\(2,1\/.*\$A\$2.*\$D\$2/);
assert.match(detectorFinal.Sheets[cabinet].G7.f, /RIGHT\(C7,3\)="_TC"/);
assert.equal(detectorFinal.Sheets[cabinet].G3.v, detectorPlan.devices[0].panelDestination);
const originalPanel = XLSX.read(panelBytes, { type: 'array', cellStyles: true, sheetStubs: true }).Sheets['侦测器面板详细表'];
const exportedPanel = detectorFinal.Sheets['侦测器面板详细表'];
assert.deepEqual(exportedPanel['!merges'], originalPanel['!merges']);
for (const [index, row] of (originalPanel['!rows'] ?? []).entries()) {
  if (row?.hpt !== undefined) assert.equal(exportedPanel['!rows']?.[index]?.hpt, row.hpt);
}
if (typeof DOMParser !== 'undefined') {
  assert.equal(exportedPanel.A1.s.font.name, panel.sheet.A1.s.font.name);
  assert.equal(exportedPanel.A1.s.font.sz, panel.sheet.A1.s.font.sz);
  assert.equal(exportedPanel.A1.s.border.bottom.style, panel.sheet.A1.s.border.bottom.style);
  assert.equal(exportedPanel.A1.s.alignment.horizontal, panel.sheet.A1.s.alignment.horizontal);
}
for (const [address, cell] of Object.entries(originalPanel)) {
  if (address.startsWith('!') || cell.t === 'z') continue;
  assert.equal(exportedPanel[address]?.v, cell.v, address);
  assert.equal(exportedPanel[address]?.f, cell.f, address);
}
for (const [index, column] of (originalPanel['!cols'] ?? []).entries()) {
  if (column) assert.equal(exportedPanel['!cols']?.[index]?.width, column.width);
}
assert.equal(exportedPanel['!ref'], originalPanel['!ref']);
assert.deepEqual(exportedPanel['!cols']?.map(col => col?.hidden), originalPanel['!cols']?.map(col => col?.hidden));
const legacySampleSheet = detectorSample.Sheets[detectorSample.SheetNames[0]];
const defaultDestination = legacySampleSheet.G3.f!;
legacySampleSheet.G3.f = defaultDestination.replaceAll("'侦测器面板详细表'!", '侦测器面板详细表!');
assert.notEqual(legacySampleSheet.G3.f, defaultDestination);
assert.equal(buildSignalWorkbooks(detectorPlan.devices, detectorSample, panel).Sheets[cabinet].G3.f, defaultDestination);
legacySampleSheet.G3.f = 'IFERROR(INDEX(\'侦测器面板详细表\'!$I:$I,MATCH(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(UPPER(IF(RIGHT(C3,3)="_TC",LEFT(C3,LEN(C3)-3),C3)),"-","_")," ",""),CHAR(9),""),CHAR(10),""),CHAR(13),""),\'侦测器面板详细表\'!$H:$H,0)),"未找到")';
assert.equal(buildSignalWorkbooks(detectorPlan.devices, detectorSample, panel).Sheets[cabinet].G3.f, detectorFinal.Sheets[cabinet].G3.f);

async function verifyWrittenFormulas(source: XLSX.WorkBook) {
  const data = await writeSignalWorkbook(source);
  const archive = await JSZip.loadAsync(data);
  const xml = await archive.file('xl/workbook.xml')!.async('string');
  assert.match(xml, /<calcPr\b[^>]*calcMode="auto"[^>]*fullCalcOnLoad="1"[^>]*forceFullCalc="1"/);
  const written = readSignalSample(data);
  let formulas = 0;
  for (const name of source.SheetNames) {
    for (const [address, cell] of Object.entries(source.Sheets[name])) {
      if (!cell?.f) continue;
      formulas++;
      assert.equal(written.Sheets[name][address]?.f, cell.f, name + '!' + address);
      if (cell.f.includes('\n')) {
        assert.equal(written.Sheets[name][address].v, cell.v);
        if (typeof DOMParser !== 'undefined' && /^M\d+$/.test(address)) {
          assert.equal(written.Sheets[name][address].s?.alignment?.wrapText, true);
        }
      }
    }
  }
  return { data, formulas };
}

async function saveExamples() {
  const exampleResult = await verifyWrittenFormulas(workbook);
  const sampleResult = await verifyWrittenFormulas(buildSignalSample(detectorPlan.devices, panel));
  const finalResult = await verifyWrittenFormulas(buildSignalWorkbooks(detectorPlan.devices, detectorSample, panel));
  const output = process.argv[2] === '--check' ? undefined
    : resolve(process.argv[2] ?? 'outputs/signal-cable-review/signal-cable-full-examples-revised.xlsx');
  if (output) writeFileSync(output, new Uint8Array(exampleResult.data));
  console.log(JSON.stringify({ output, sheets: readback.SheetNames.length, examples,
    formulas: exampleResult.formulas + sampleResult.formulas + finalResult.formulas }));
}

saveExamples().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
