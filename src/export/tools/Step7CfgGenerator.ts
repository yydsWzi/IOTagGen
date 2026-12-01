import * as iconv from 'iconv-lite';
import type { PLCConfig, SlotConfig } from '../../types';
import { isCommunicationModule } from '../../types';
import { findAllConflictsWithDetails, MAX_ADDRESS } from './AddressConflictChecker';
import { formatImIp, getImIpAssignments, getImIpSubnet, IM_SUBNET_MASK, parseImIp } from './ImIpAddress';
import { getValidatedStationCommunication, getStationProtocol } from './StationCommunication';

export type Step7CfgEncoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'gb18030';

export interface DecodedStep7Cfg {
  text: string;
  encoding: Step7CfgEncoding;
  hasBom: boolean;
}

export interface Step7CfgAddress {
  direction: 'input' | 'output';
  values: number[];
  lineStart: number;
  lineEnd: number;
  numberSpans: Array<{ start: number; end: number }>;
}

export interface Step7CfgRecord {
  systemId: number;
  ioAddress?: number;
  slot?: number;
  subslot?: number;
  mlfb: string;
  version: string;
  moduleName: string;
  deviceName: string;
  rawText: string;
  start: number;
  end: number;
  addresses: Step7CfgAddress[];
  parameterKeys: string[];
}

export interface Step7CfgIoAddressGroup {
  key: string;
  systemId: number;
  ioAddress: number;
  name: string;
  records: Step7CfgRecord[];
  slots: Step7CfgRecord[];
}

export interface ParsedStep7Cfg {
  fileVersion: string;
  step7Version: string;
  stationName: string;
  records: Step7CfgRecord[];
  ioAddressGroups: Step7CfgIoAddressGroup[];
  warnings: string[];
}

export interface Step7CfgGenerationResult {
  text: string;
  moduleCount: number;
  stationCount: number;
  stationName: string;
}

interface ModuleProfile {
  ioType: 'DI' | 'DO' | 'AI' | 'AO';
  points: number;
  mlfb: string;
  version?: string;
}

interface TextLine {
  text: string;
  newline: string;
  start: number;
  end: number;
}

interface TextEdit {
  start: number;
  end: number;
  replacement: string;
}

const MODULE_PROFILES: ModuleProfile[] = [
  { ioType: 'DI', points: 8, mlfb: '6DL1 131-6DF00-0PK0' },
  { ioType: 'DI', points: 16, mlfb: '6DL1 131-6BH00-0PH1' },
  { ioType: 'DI', points: 32, mlfb: '6DL1 131-6BL00-0PH1' },
  { ioType: 'DO', points: 8, mlfb: '6DL1 132-6BF20-0PK0', version: 'V1.0' },
  { ioType: 'DO', points: 16, mlfb: '6DL1 132-6BH00-0PH1' },
  { ioType: 'DO', points: 32, mlfb: '6DL1 132-6BL00-0PH1' },
  { ioType: 'AI', points: 8, mlfb: '6DL1 134-6AF00-0PH1', version: 'V1.0' },
  { ioType: 'AI', points: 16, mlfb: '6DL1 134-6GH00-0PH1', version: 'V1.0' },
  { ioType: 'AO', points: 4, mlfb: '6DL1 135-6UD00-0PK0', version: 'V1.0' },
  { ioType: 'AO', points: 8, mlfb: '6DL1 135-6TF00-0PH1', version: 'V1.0' },
];

export const BUILTIN_STEP7_CFG_SPEC = 'CPU 410-5H（6ES7 410-5HX08-0AB0 V8.2）· ET200SP HA 双 IM（6DL1 155-6AU00-0PM0 V1.2）· 单一 PNIO 子网';
export const BUILTIN_STEP7_CFG_IO = 'DI 8/16/32 点 · DO 8/16/32 点 · AI 8/16 点 · AO 4/8 点';

export function decodeStep7Cfg(bytes: Uint8Array): DecodedStep7Cfg {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'utf-8', hasBom: true };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16le', hasBom: true };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16be', hasBom: true };
  }

  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8', hasBom: false };
  } catch {
    return { text: new TextDecoder('gb18030', { fatal: true }).decode(bytes), encoding: 'gb18030', hasBom: false };
  }
}

export function encodeStep7Cfg(text: string, encoding: Step7CfgEncoding, hasBom: boolean): Uint8Array {
  let encoded: Uint8Array;
  if (encoding === 'utf-8') {
    encoded = new TextEncoder().encode(text);
  } else if (encoding === 'gb18030') {
    encoded = new Uint8Array(iconv.encode(text, 'gb18030'));
  } else {
    encoded = new Uint8Array(text.length * 2);
    for (let index = 0; index < text.length; index++) {
      const codeUnit = text.charCodeAt(index);
      encoded[index * 2] = encoding === 'utf-16le' ? codeUnit & 0xff : codeUnit >> 8;
      encoded[index * 2 + 1] = encoding === 'utf-16le' ? codeUnit >> 8 : codeUnit & 0xff;
    }
  }

  if (!hasBom) return encoded;
  const bom = encoding === 'utf-8'
    ? [0xef, 0xbb, 0xbf]
    : encoding === 'utf-16le'
      ? [0xff, 0xfe]
      : encoding === 'utf-16be'
        ? [0xfe, 0xff]
        : [];
  if (!bom.length) return encoded;
  const result = new Uint8Array(bom.length + encoded.length);
  result.set(bom, 0);
  result.set(encoded, bom.length);
  return result;
}

function getLines(text: string): TextLine[] {
  const lines: TextLine[] = [];
  let start = 0;
  while (start < text.length) {
    let lineEnd = start;
    while (lineEnd < text.length && text[lineEnd] !== '\r' && text[lineEnd] !== '\n') lineEnd++;
    let end = lineEnd;
    if (text[end] === '\r' && text[end + 1] === '\n') end += 2;
    else if (text[end] === '\r' || text[end] === '\n') end += 1;
    lines.push({ text: text.slice(start, lineEnd), newline: text.slice(lineEnd, end), start, end });
    start = end;
  }
  return lines;
}

function parseAddressValues(line: TextLine, direction: 'input' | 'output'): Step7CfgAddress | null {
  const addressMatch = line.text.match(/^\s*ADDRESS\s+(.+)$/i);
  if (!addressMatch) return null;

  const valueText = addressMatch[1];
  const valueStart = line.text.length - valueText.length;
  const numberMatches = [...valueText.matchAll(/\d+/g)];
  const values = numberMatches.map((match) => Number(match[0]));
  if (!/^\d+(?:\s*,\s*\d+){5}\s*$/.test(valueText) || !values.every(Number.isSafeInteger)) {
    throw new Error(`CFG ADDRESS 记录必须包含六个有效整数：${line.text.trim()}`);
  }
  return {
    direction,
    values,
    lineStart: line.start,
    lineEnd: line.end,
    numberSpans: numberMatches.map((match) => ({
      start: valueStart + (match.index || 0),
      end: valueStart + (match.index || 0) + match[0].length,
    })),
  };
}

function parseSubsystemRecord(lines: TextLine[], firstLineIndex: number): { record: Step7CfgRecord; lastLineIndex: number } {
  const headerLine = lines[firstLineIndex];
  const header = headerLine.text.trim();
  const location = header.split('"', 1)[0];
  const systemId = Number(location.match(/^IOSUBSYSTEM\s+(\d+)/i)?.[1]);
  const ioAddressValue = location.match(/\bIOADDRESS\s+(\d+)/i)?.[1];
  const slotValue = location.match(/\bSLOT\s+(\d+)/i)?.[1];
  const subslotValue = location.match(/\bSUBSLOT\s+(\d+)/i)?.[1];
  const quotedValues = [...header.matchAll(/"([^"]*)"/g)].map((match) => match[1]);
  const version = quotedValues.length > 1 && /^V\d/i.test(quotedValues[1]) ? quotedValues[1] : '';

  let depth = 0;
  let sawBegin = false;
  let lastLineIndex = -1;
  for (let index = firstLineIndex; index < lines.length; index++) {
    const current = lines[index].text.trim();
    if (index > firstLineIndex && /^IOSUBSYSTEM\b/i.test(current)) break;
    if (/^BEGIN$/i.test(current)) {
      depth += 1;
      sawBegin = true;
    } else if (/^END$/i.test(current) && sawBegin) {
      depth -= 1;
      if (depth === 0) {
        lastLineIndex = index;
        break;
      }
    }
  }
  if (lastLineIndex < 0) {
    throw new Error(`IOSUBSYSTEM 记录从第 ${firstLineIndex + 1} 行开始，但没有匹配的 END。`);
  }

  const rawText = lines.slice(firstLineIndex, lastLineIndex + 1).map((line) => line.text + line.newline).join('');
  let direction: 'input' | 'output' | null = null;
  const addresses: Step7CfgAddress[] = [];
  const parameterKeys: string[] = [];
  let deviceName = '';

  for (let index = firstLineIndex + 1; index < lastLineIndex; index++) {
    const line = lines[index];
    const trimmed = line.text.trim();
    if (/^LOCAL_IN_ADDRESSES\b/i.test(trimmed)) direction = 'input';
    else if (/^LOCAL_OUT_ADDRESSES\b/i.test(trimmed)) direction = 'output';
    else if (/^PARAMETER\s*$/i.test(trimmed)) direction = null;
    else if (/^DEVICE_NAME\s+"([^"]*)"/i.test(trimmed)) deviceName = trimmed.match(/^DEVICE_NAME\s+"([^"]*)"/i)?.[1] || '';
    else if (/^END$/i.test(trimmed)) direction = null;

    if (direction) {
      const address = parseAddressValues(line, direction);
      if (address) {
        addresses.push({
          ...address,
          lineStart: address.lineStart - headerLine.start,
          lineEnd: address.lineEnd - headerLine.start,
        });
      }
    }
    if (/^PARAMETER\s*$/i.test(trimmed)) {
      for (let parameterIndex = index + 1; parameterIndex < lastLineIndex; parameterIndex++) {
        const parameterLine = lines[parameterIndex].text;
        if (/^\s*END\s*$/i.test(parameterLine)) break;
        const key = parameterLine.match(/^\s{2,}([A-Z][A-Z0-9_]*)\s*,/i)?.[1];
        if (key) parameterKeys.push(key);
      }
    }
  }

  const record: Step7CfgRecord = {
    systemId,
    ioAddress: ioAddressValue === undefined ? undefined : Number(ioAddressValue),
    slot: slotValue === undefined ? undefined : Number(slotValue),
    subslot: subslotValue === undefined ? undefined : Number(subslotValue),
    mlfb: quotedValues[0] || '',
    version,
    moduleName: quotedValues.length > (version ? 2 : 1) ? quotedValues[quotedValues.length - 1] : '',
    deviceName,
    rawText,
    start: headerLine.start,
    end: lines[lastLineIndex].end,
    addresses,
    parameterKeys,
  };
  return { record, lastLineIndex };
}

function groupIoAddresses(records: Step7CfgRecord[]): Step7CfgIoAddressGroup[] {
  const groups = new Map<string, Step7CfgIoAddressGroup>();
  for (const record of records) {
    if (record.ioAddress === undefined) continue;
    const key = `${record.systemId}:${record.ioAddress}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        systemId: record.systemId,
        ioAddress: record.ioAddress,
        name: '',
        records: [],
        slots: [],
      };
      groups.set(key, group);
    }
    group.records.push(record);
    if (record.slot !== undefined) group.slots.push(record);
    if (!group.name && (record.deviceName || record.moduleName)) group.name = record.deviceName || record.moduleName;
  }
  return [...groups.values()].sort((a, b) => a.systemId - b.systemId || a.ioAddress - b.ioAddress);
}

export function parseStep7Cfg(text: string): ParsedStep7Cfg {
  const lines = getLines(text);
  const records: Step7CfgRecord[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (!/^\s*IOSUBSYSTEM\b/i.test(lines[index].text)) continue;
    const parsed = parseSubsystemRecord(lines, index);
    records.push(parsed.record);
    index = parsed.lastLineIndex;
  }

  const warnings: string[] = [];
  if (!records.length) warnings.push('文件中没有 IOSUBSYSTEM 记录，无法按硬件站点解析模块。');
  return {
    fileVersion: text.match(/^FILEVERSION\s+"([^"]+)"/im)?.[1] || '',
    step7Version: text.match(/^#STEP7_VERSION\s+(.+)$/im)?.[1]?.trim() || '',
    stationName: text.match(/^STATION\s+[^,]+,\s*"([^"]+)"/im)?.[1] || '',
    records,
    ioAddressGroups: groupIoAddresses(records),
    warnings,
  };
}

function getConfiguredPoints(slot: SlotConfig, config: PLCConfig): number {
  return slot.moduleType === 'DI' ? config.diModuleSize
    : slot.moduleType === 'DO' ? config.doModuleSize
    : slot.moduleType === 'AI' ? config.aiModuleSize
    : config.aoModuleSize;
}

function getModuleProfile(slot: SlotConfig, config: PLCConfig): ModuleProfile {
  const points = getConfiguredPoints(slot, config);
  const profile = MODULE_PROFILES.find((candidate) => candidate.ioType === slot.moduleType && candidate.points === points);
  if (!profile) throw new Error(`${slot.moduleType}${points} 点模块没有匹配的 CFG 母版，请先在源 CFG 中添加并验证该型号。`);
  return profile;
}

function getRangeLength(start: number, end: number, label: string): number {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > MAX_ADDRESS) {
    throw new Error(`${label}地址范围无效：${start}–${end}。`);
  }
  return end - start + 1;
}

function getUpdatedAddressLine(rawBlock: string, address: Step7CfgAddress, startAddress: number, length: number): string {
  const line = rawBlock.slice(address.lineStart, address.lineEnd);
  const [start, , size] = address.numberSpans;
  return line.slice(0, start.start) + startAddress + line.slice(start.end, size.start) + length + line.slice(size.end);
}

function cloneModuleRecord(master: Step7CfgRecord, group: { systemId: number; ioAddress: number }, slot: SlotConfig, config: PLCConfig, newline: string): string {
  const profile = getModuleProfile(slot, config);
  const headerNewlineIndex = master.rawText.search(/[\r\n]/);
  const headerEnd = headerNewlineIndex < 0 ? master.rawText.length : headerNewlineIndex + 1;
  const header = master.rawText.slice(0, headerEnd);
  const location = /^(\s*IOSUBSYSTEM\s+)\d+(\s*,\s*IOADDRESS\s+)\d+(\s*,\s*SLOT\s+)\d+/i;
  if (!location.test(header)) throw new Error(`CFG 母版 ${profile.mlfb} 缺少有效的槽位定位字段。`);
  const edits: TextEdit[] = [{
    start: 0,
    end: headerEnd,
    replacement: header.replace(location,
      (_, system, io, position) => `${system}${group.systemId}${io}${group.ioAddress}${position}${slot.slotNumber}`)
      .replace(/"([^"\r\n]*)"(?=[ \t]*(?:\r|\n|$))/, (_, name: string) => '"' + name.replace(/_/g, '-') + '"'),
  }];

  const requiredDirections = slot.moduleType === 'DO' || slot.moduleType === 'AO'
    ? ['input', 'output'] as const
    : ['input'] as const;
  for (const direction of requiredDirections) {
    const addresses = master.addresses.filter((entry) => entry.direction === direction);
    if (addresses.length !== 1) throw new Error(`CFG 母版 ${profile.mlfb} 必须含有一条 ${direction === 'input' ? 'I' : 'Q'} 区 ADDRESS。`);
    const [address] = addresses;
    const usesDiagnosticI = (slot.moduleType === 'DO' || slot.moduleType === 'AO') && direction === 'input';
    const start = usesDiagnosticI ? slot.iStartAddress : slot.startAddress;
    const end = usesDiagnosticI ? slot.iEndAddress : slot.endAddress;
    const length = getRangeLength(start, end, `${slot.moduleType} 槽位 ${slot.slotNumber} `);
    if (length !== address.values[2]) throw new Error(`槽位 ${slot.slotNumber} 的地址长度 ${length} 与母版 ${profile.mlfb} 的长度 ${address.values[2]} 不符。`);
    edits.push({
      start: address.lineStart,
      end: address.lineEnd,
      replacement: getUpdatedAddressLine(master.rawText, address, start, length),
    });
  }
  let output = master.rawText;
  edits.sort((a, b) => b.start - a.start);
  for (const edit of edits) output = output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  if (!output.endsWith('\n') && !output.endsWith('\r')) output += newline;
  return output;
}

function getLineEnding(text: string): string {
  return text.match(/\r\n|\n|\r/)?.[0] || '\n';
}

function profileMatchesRecord(profile: ModuleProfile, record: Step7CfgRecord): boolean {
  return record.mlfb.toUpperCase() === profile.mlfb.toUpperCase()
    && (!profile.version || record.version.toUpperCase() === profile.version.toUpperCase());
}

function isReplaceableIoRecord(record: Step7CfgRecord): boolean {
  return record.ioAddress !== undefined && record.slot !== undefined && record.slot >= 2 && (
    MODULE_PROFILES.some((profile) => profileMatchesRecord(profile, record))
  );
}

function isRedundantStep7CfgStation(group: Step7CfgIoAddressGroup): boolean {
  return [0, 1].every((slot) => {
    const records = group.slots.filter((record) => record.subslot === undefined && record.slot === slot);
    return records.length === 1 && /^6DL1 155-6AU00-0PM0$/i.test(records[0].mlfb);
  });
}

function applyCfgEdits(source: string, edits: TextEdit[]): string {
  let result = source;
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    result = result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }
  return result;
}

function getStationMaster(parsed: ParsedStep7Cfg): Step7CfgIoAddressGroup {
  if (parsed.fileVersion !== '3.2') {
    throw new Error('内置模板须使用 FILEVERSION 3.2。');
  }
  const stations = parsed.ioAddressGroups.filter(isRedundantStep7CfgStation);
  if (stations.length !== 1) throw new Error('CFG 底稿须包含一个完整的 ET200SP HA 双 IM 从站作为母版。');
  const [station] = stations;
  const stationHeaders = station.records.filter((record) => record.slot === undefined);
  if (stationHeaders.length !== 1 || !/^R1:6DL1 155-6AU00-0PM0$/i.test(stationHeaders[0].mlfb)
    || ![0, 1].every((slot) => [1, 2, 3].every((subslot) =>
      station.slots.filter((record) => record.slot === slot && record.subslot === subslot).length === 1,
    ))) {
    throw new Error('CFG 从站母版缺少 R1 站头或 SLOT 0/1 下的接口及端口子槽。');
  }
  if (!parsed.records.some((record) => record.systemId === station.systemId && record.ioAddress === undefined)) {
    throw new Error('CFG 底稿缺少从站对应的 IOSUBSYSTEM 网络记录。');
  }
  return station;
}

function getProfinetDeviceName(value: string): string {
  const suffix = value.slice(value.lastIndexOf('-')).toLowerCase();
  const base = value.slice(0, -suffix.length).normalize('NFKC').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]*/, '').slice(0, 63 - suffix.length).replace(/-+$/, '');
  return (base || 'rio') + suffix;
}

function getCfgName(value: string): string {
  return value.trim().replace(/[_"\x00-\x1f]/g, '-');
}

const CPU_MODULE_HEADER = /^([ \t]*RACK[ \t]+)([01])([ \t]*,[ \t]*SLOT[ \t]+\d+[ \t]*,[ \t]*"6ES7[ \t]+410-5H[^"\r\n]*"(?:[ \t]+"[^"\r\n]*")?[ \t]*,[ \t]*)"[^"\r\n]*"/gim;

function renameCpuInterfaces(text: string, plcName: string): string {
  const lines = getLines(text);
  const edits: TextEdit[] = [];
  const interfaceHeader = /^[ \t]*RACK[ \t]+([01])[ \t]*,[ \t]*SLOT[ \t]+\d+[ \t]*,[ \t]*SUBSLOT[ \t]+(5|8)[ \t]*,[ \t]*"_?S7H_HSP_IO_CONTROLLER_(?:2_)?410_5H[^"\r\n]*"/i;
  for (const [index, line] of lines.entries()) {
    const match = line.text.match(interfaceHeader);
    if (!match) continue;
    const [, rack, port] = match;
    const name = plcName + '-X' + port + (rack === '0' ? '-A' : '-B');
    const { record } = parseSubsystemRecord(lines, index);
    const header = line.text.replace(/"[^"]*"([ \t]*)$/, (_, trailing) => '"' + name + '"' + trailing);
    const body = record.rawText.slice(line.text.length).replace(/^([ \t]*DEVICE_NAME[ \t]+)"[^"\r\n]*"/im,
      (_, prefix) => prefix + '"' + name + '"');
    edits.push({ start: record.start, end: record.end, replacement: header + body });
  }
  return applyCfgEdits(text, edits);
}

function readCfgIp(text: string): number | undefined {
  const value = text.match(/^[ \t]*IPADDRESS[ \t]+"([0-9a-f]{8})"/im)?.[1];
  return value ? Number.parseInt(value, 16) : undefined;
}

function validateHaTemplateSubnet(stations: Step7CfgIoAddressGroup[]) {
  const subnets = new Set<string>();
  for (const station of stations) {
    for (const record of station.records) {
      if (record.subslot !== undefined || (record.slot !== undefined && record.slot > 1)) continue;
      const ip = readCfgIp(record.rawText);
      if (!ip || /^[ \t]*IPACTIVE[ \t]+"0"/im.test(record.rawText)) continue;
      const textMask = record.rawText.match(/^[ \t]*SUBNETMASK[ \t]+"([0-9a-f]{8})"/im)?.[1];
      if (!textMask) throw new Error('HA 从站母版的 IM 缺少有效的 SUBNETMASK。');
      const mask = parseInt(textMask, 16);
      subnets.add(((ip & mask) >>> 0) + '/' + mask);
    }
  }
  if (subnets.size > 1) throw new Error('HA 从站母版的 IM 必须共用同一子网，请在 HW Config 中调整后重新导出 CFG。');
}

function writeCfgIp(text: string, address: number, usedIps: Set<number>): string {
  if (readCfgIp(text) === undefined || !/^[ \t]*SUBNETMASK[ \t]+"[0-9a-f]{8}"/im.test(text)) {
    throw new Error('CFG 网络接口母版须包含有效的 IPADDRESS 和 SUBNETMASK。');
  }
  const gateway = text.match(/^[ \t]*ROUTERADDRESS[ \t]+"([0-9a-f]{8})"/im)?.[1];
  const gatewayIp = gateway ? Number.parseInt(gateway, 16) : 0;
  // A gateway inherited from a different subnet or claimed by an interface is unusable.
  if (gatewayIp && (getImIpSubnet(gatewayIp) !== getImIpSubnet(address) || usedIps.has(gatewayIp))) {
    text = text.replace(/^([ \t]*ROUTERADDRESS[ \t]+)"[^"]*"/im, '$1"00000000"')
      .replace(/^([ \t]*ROUTERACTIVE[ \t]+)"[^"]*"/im, '$1"0"');
  }
  const hex = address.toString(16).padStart(8, '0').toUpperCase();
  return text.replace(/^([ \t]*IPADDRESS[ \t]+)"[^"]*"/im, '$1"' + hex + '"')
    .replace(/^([ \t]*SUBNETMASK[ \t]+)"[^"]*"/im, '$1"' + IM_SUBNET_MASK + '"')
    .replace(/^([ \t]*IPACTIVE[ \t]+)"[^"]*"/im, '$1"1"');
}

function getControllerIpEdits(
  outer: string, master: Step7CfgIoAddressGroup, subnetStart: number, imIps: Set<number>, excluded: TextEdit[],
) {
  const lines = getLines(outer);
  const controllers = lines.flatMap((line, index) => {
    const header = line.text.match(/^[ \t]*CONTROLLER[ \t]+IOSUBSYSTEM[ \t]+(\d+)[ \t]*,[ \t]*"([^"]+)"/i);
    if (!header) return [];
    const { record } = parseSubsystemRecord(lines, index);
    return [{ record, system: Number(header[1]), subnet: header[2] }];
  });
  const primary = controllers.find(({ system }) => system === master.systemId);
  if (!primary) throw new Error('CFG 底稿缺少从站对应的 PROFINET 控制器。');
  const candidates = controllers.filter((controller) => controller !== primary && controller.subnet === primary.subnet);
  if (candidates.length !== 1) throw new Error('CFG 底稿的两个 PROFINET 控制器须连接同一个子网。');
  const paired = [primary, candidates[0]];
  const removedControllers = applyCfgEdits(outer, [...excluded, ...paired.map(({ record }) => ({ start: record.start, end: record.end, replacement: '' }))]);
  const occupied = new Set([...removedControllers.matchAll(/^[ \t]*IPADDRESS[ \t]+"([0-9a-f]{8})"/gim)]
    .map((match) => Number.parseInt(match[1], 16)).filter(Boolean));
  const conflict = [...imIps].find((ip) => occupied.has(ip));
  if (conflict !== undefined) throw new Error('IM IP ' + formatImIp(conflict) + ' 与 CFG 底稿中保留的接口重复。');
  const usedIps = new Set([...occupied, ...imIps]);
  const selections = paired.map(({ record }, side) => {
    const address = subnetStart + side + 1;
    if (usedIps.has(address)) throw new Error('CPU PN-IO 保留地址 ' + formatImIp(address) + ' 与 CFG 底稿中保留的接口重复。');
    usedIps.add(address);
    return { record, address };
  });
  const edits = selections.map(({ record, address }) => ({
    start: record.start, end: record.end, replacement: writeCfgIp(record.rawText, address, usedIps),
  }));
  return { edits, usedIps };
}

function cloneStationRecord(
  record: Step7CfgRecord, ioAddress: number, names: readonly [string, string], ips: number[], usedIps: Set<number>,
  reserveDiagnostic: (preferred: number) => number,
): string {
  let text = record.rawText;
  const edits = record.addresses.map((address) => {
    if (address.direction !== 'input' || address.values[2] !== 0) {
      throw new Error('从站接口母版的诊断 ADDRESS 须为 I 区零长度记录。');
    }
    return { start: address.lineStart, end: address.lineEnd, replacement: getUpdatedAddressLine(text, address, reserveDiagnostic(address.values[0]), 0) };
  });
  for (const edit of edits.reverse()) text = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end);

  const name = names[record.slot === 1 ? 1 : 0];
  text = text.replace(/^([ \t]*IOSUBSYSTEM[ \t]+\d+[ \t]*,[ \t]*IOADDRESS[ \t]+)\d+([^\r\n]*)/i,
    (_, prefix, fields) => prefix + ioAddress + (record.subslot === undefined
      ? fields.replace(/"[^"]*"([ \t]*)$/, (_, trailing) => '"' + name + '"' + trailing) : fields));
  text = text.replace(/^([ \t]*(?:DEVICE_NAME|RED_DEVICE_NAME)[ \t]+)"[^"]*"/gim,
    (match, prefix) => prefix + '"' + getProfinetDeviceName(/^\s*RED_DEVICE_NAME/i.test(match) ? names[1] : name) + '"');
  if (record.slot !== undefined && record.subslot === undefined) {
    text = writeCfgIp(text, ips[record.slot], usedIps);
  }
  return text.trimEnd();
}

export function generateBuiltinStep7Cfg(
  sourceText: string,
  parsed: ParsedStep7Cfg,
  config: PLCConfig,
): Step7CfgGenerationResult {
  if (config.plcType !== 'siemens' || config.slaveType !== 'ET200SP-HA' || getStationProtocol(config) !== 'profinet') {
    throw new Error('内置模板需要 Siemens + ET200SP HA + PROFINET 项目配置。');
  }
  const master = getStationMaster(parsed);
  const imAssignments = getImIpAssignments(config);
  if (imAssignments.issues.size) throw new Error('IM IP 配置无效：' + [...imAssignments.issues.values()].slice(0, 10).join('；'));
  const projectStations = config.cabinets.filter((cabinet) => !cabinet.isCPUOnly)
    .flatMap((cabinet) => cabinet.stations.map((station, stationIndex) => ({ cabinet, station, stationIndex })));
  if (!projectStations.length) throw new Error('当前 PLC 配置没有可组态的盘柜站点。');

  const plans = projectStations.map(({ cabinet, station, stationIndex }) => {
    const label = cabinet.name + ' / ' + station.name;
    const interfaces = station.slots.filter((slot) => isCommunicationModule(slot.moduleType));
    if (interfaces.length !== 2 || ![0, 1].every((number) => interfaces.some((slot) => slot.slotNumber === number && slot.moduleType === 'IM'))) {
      throw new Error(label + ' 必须配置槽位 0 和 1 的两个冗余 IM。');
    }
    const slots = station.slots.filter((slot) => !isCommunicationModule(slot.moduleType)).sort((a, b) => a.slotNumber - b.slotNumber);
    const numbers = new Set(slots.map((slot) => slot.slotNumber));
    if (numbers.size !== slots.length || slots.some((slot) => !Number.isSafeInteger(slot.slotNumber) || slot.slotNumber < 2)) {
      throw new Error(label + ' 的 I/O 物理槽位必须是从 2 开始的不重复整数。');
    }
    const ips = [0, 1].map((side) => {
      const slot = interfaces.find((item) => item.slotNumber === side)!;
      const ip = parseImIp(imAssignments.addresses.get(slot.id) ?? '');
      if (ip === undefined) throw new Error(label + ' 缺少 IM IP。');
      return ip;
    });
    const cabinetName = getCfgName(cabinet.name);
    const suffix = cabinet.stations.length > 1 ? String(stationIndex + 1) : '';
    const names = [cabinetName + '-A' + suffix, cabinetName + '-B' + suffix] as const;
    return { names, slots, ips };
  });

  const requestedProfiles = new Set(plans.flatMap(({ slots }) => slots.map((slot) => getModuleProfile(slot, config))));
  const moduleSources = new Map<ModuleProfile, Step7CfgRecord>();
  const missing: string[] = [];
  for (const profile of requestedProfiles) {
    const uploaded = master.slots.filter((record) => record.subslot === undefined && isReplaceableIoRecord(record) && profileMatchesRecord(profile, record));
    const label = profile.ioType + profile.points + '（' + profile.mlfb + (profile.version ? ' ' + profile.version : '') + '）';
    if (uploaded.length === 0) { missing.push(label); continue; }
    if (uploaded.length > 1) throw new Error('CFG 底稿中 ' + label + ' 有多条母版，请保留一条。');
    const selected = uploaded[0];
    if (master.slots.some((record) => record.slot === selected.slot && record.subslot !== undefined)) {
      throw new Error(label + ' 的母版含有 I/O SUBSLOT，当前样例未包含该类模块结构，请在 HW Config 中单独调整。');
    }
    moduleSources.set(profile, selected);
  }
  if (missing.length) throw new Error('请完善 CFG 底稿，缺少以下模块母版：' + missing.join('、') + '。');

  const newline = getLineEnding(sourceText);
  const outerEdits = master.records.map((record) => ({ start: record.start, end: record.end, replacement: '' }));
  const outer = applyCfgEdits(sourceText, outerEdits);
  const busyIoAddresses = new Set(parsed.ioAddressGroups.filter((group) => group !== master && group.systemId === master.systemId).map((group) => group.ioAddress));
  const imIps = new Set(plans.flatMap(({ ips }) => ips));
  const controllerIps = getControllerIpEdits(sourceText, master, getImIpSubnet(plans[0].ips[0]), imIps, outerEdits);
  const diagnosticAddresses = new Set([...outer.matchAll(/^[ \t]*ADDRESS[ \t]+(\d+)[ \t]*,/gim)].map((match) => Number(match[1])));
  const reserveDiagnostic = (preferred: number) => {
    let address = preferred;
    while (diagnosticAddresses.has(address)) address--;
    if (address <= MAX_ADDRESS) throw new Error('CFG 母版诊断地址空间不足，无法分配到全部从站。');
    diagnosticAddresses.add(address);
    return address;
  };
  const stationShell = master.records.filter((record) => record.slot === undefined || record.slot < 2);
  const blocks: string[] = [];
  const generatedSlots = new Set<string>();
  let moduleCount = 0;
  let ioAddress = master.ioAddress;
  for (const { names, slots, ips } of plans) {
    while (busyIoAddresses.has(ioAddress)) ioAddress++;
    if (ioAddress < 1 || ioAddress > 255) throw new Error('PROFINET 从站 IOADDRESS 超出 1–255。');
    const location = { systemId: master.systemId, ioAddress };
    blocks.push(...stationShell.map((record) => cloneStationRecord(record, ioAddress, names, ips, controllerIps.usedIps, reserveDiagnostic)));
    for (const slot of slots) {
      const module = moduleSources.get(getModuleProfile(slot, config))!;
      blocks.push(cloneModuleRecord(module, location, slot, config, newline).trimEnd());
      generatedSlots.add(master.systemId + ':' + ioAddress + ':' + slot.slotNumber);
      moduleCount++;
    }
    ioAddress++;
  }

  const conflicts = findAllConflictsWithDetails({
    cabinets: config.cabinets,
    diModuleSize: config.diModuleSize,
    doModuleSize: config.doModuleSize,
    aiModuleSize: config.aiModuleSize,
    aoModuleSize: config.aoModuleSize,
    addressStrategy: 'et200sp-ha',
  });
  if (conflicts.length) {
    const conflictDetails = conflicts.slice(0, 10).map((conflict) =>
      `${conflict.cabinetName} ${conflict.stationName} ${conflict.slotAName} ${conflict.rangeAType}区${conflict.rangeAStart}-${conflict.rangeAEnd} 与 ${conflict.slotBName} ${conflict.rangeBType}区${conflict.rangeBStart}-${conflict.rangeBEnd}`,
    );
    throw new Error(`模块配置存在地址冲突，无法生成 CFG：${conflictDetails.join('；')}`);
  }

  outerEdits[0].replacement = blocks.join(newline + newline) + newline;
  const plcName = getCfgName(config.plcModel) || getCfgName(config.projectName) || getCfgName(parsed.stationName);
  const stationName = plcName.slice(0, 64);
  const namedCpu = applyCfgEdits(sourceText, [...outerEdits, ...controllerIps.edits])
    .replace(/^([ \t]*STATION[^,\r\n]*,[ \t]*)"[^"\r\n]*"/im, (_, prefix) => prefix + '"' + stationName + '"')
    .replace(CPU_MODULE_HEADER, (_, prefix, rack, fields) => prefix + rack + fields + '"' + plcName + (rack === '0' ? '-A' : '-B') + '"');
  const text = renameCpuInterfaces(namedCpu, plcName);

  const output = parseStep7Cfg(text);
  const outputStations = output.ioAddressGroups.filter(isRedundantStep7CfgStation);
  for (const [index, group] of outputStations.entries()) {
    const plan = plans[index];
    if (!plan || group.records.find((record) => record.slot === undefined)?.moduleName !== plan.names[0]
      || ![0, 1].every((side) => group.slots.some((record) => record.slot === side && record.subslot === undefined
      && record.moduleName === plan.names[side] && readCfgIp(record.rawText) === plan.ips[side] && /^[ \t]*SUBNETMASK[ \t]+"FFFFFF00"/im.test(record.rawText)))) {
      throw new Error('回读 CFG 时发现从站名称、IM 名称或网络地址与模块配置不一致。');
    }
  }
  if (outputStations.length !== plans.length) {
    throw new Error('回读 CFG 时发现从站数量与项目配置不一致。');
  }
  validateGeneratedIO(output, generatedSlots, moduleCount);
  return { text, moduleCount, stationCount: plans.length, stationName };
}

function validateGeneratedIO(output: ParsedStep7Cfg, generatedSlots: Set<string>, moduleCount: number) {
  const usedSlots = new Set<string>();
  const ranges = output.records.flatMap((record) => {
    const slotKey = `${record.systemId}:${record.ioAddress}:${record.slot}`;
    const generated = generatedSlots.has(slotKey);
    if (generated && record.subslot === undefined) {
      if (usedSlots.has(slotKey)) throw new Error(`生成的 CFG 存在重复槽位 ${slotKey}。`);
      usedSlots.add(slotKey);
    }
    return record.addresses.filter(({ values }) => values[2] > 0).map(({ direction, values }) => ({
      direction, start: values[0], end: values[0] + values[2] - 1, generated, slotKey,
    }));
  });
  if (usedSlots.size !== moduleCount) throw new Error('回读 CFG 时发现生成的物理槽位数量不一致。');
  for (const range of ranges.filter((entry) => entry.generated)) {
    const conflict = ranges.find((other) => other.slotKey !== range.slotKey && other.direction === range.direction
      && range.start <= other.end && other.start <= range.end);
    if (conflict) {
      const zone = range.direction === 'input' ? 'I' : 'Q';
      throw new Error(`CFG ${zone} 区地址冲突：${range.slotKey}（${range.start}–${range.end}）与 ${conflict.slotKey}（${conflict.start}–${conflict.end}）。`);
    }
  }
}

type ModuleKind = Pick<ModuleProfile, 'ioType' | 'points'>;

function readModuleKind(record: Step7CfgRecord): ModuleKind | undefined {
  const name = record.moduleName.normalize('NFKC').toUpperCase();
  const [, typeFirst, pointsLast] = name.match(/\b(DI|DO|DQ|AI|AO|AQ)[\s_-]*(\d+)(?=\b|X)/) ?? [];
  const [, pointsFirst, typeLast] = name.match(/\b(\d+)[\s_-]*X?[\s_-]*(DI|DO|DQ|AI|AO|AQ)\b/) ?? [];
  const type = typeFirst ?? typeLast;
  if (type) {
    const ioType = type === 'DQ' ? 'DO' : type === 'AQ' ? 'AO' : type;
    return { ioType: ioType as ModuleKind['ioType'], points: Number(pointsLast ?? pointsFirst) };
  }
  return MODULE_PROFILES.find((profile) => profileMatchesRecord(profile, record));
}

export function getStep7CfgStationTemplates(parsed: ParsedStep7Cfg): Step7CfgIoAddressGroup[] {
  return parsed.ioAddressGroups.filter((group) => group.records.some((record) => record.slot === undefined));
}

function patchTemplateLocation(record: Step7CfgRecord, ioAddress: number, slot = record.slot): string {
  return record.rawText.replace(/^([ \t]*IOSUBSYSTEM[ \t]+\d+[ \t]*,[ \t]*IOADDRESS[ \t]+)\d+([^\r\n]*)/i,
    (_, prefix: string, fields: string) => prefix + ioAddress + (slot === undefined ? fields
      : fields.replace(/^([ \t]*,[ \t]*SLOT[ \t]+)\d+/i, (_slot, label) => label + slot)));
}

function readModuleAddressStarts(records: Step7CfgRecord[], slot: SlotConfig, config: PLCConfig): Map<Step7CfgAddress, number> {
  const input = slot.moduleType === 'DI' || slot.moduleType === 'AI';
  const ha = config.addressStrategy === 'et200sp-ha' || config.slaveType === 'ET200SP-HA';
  const assigned = new Map<Step7CfgAddress, number>();
  for (const direction of ['input', 'output'] as const) {
    const addresses = records.flatMap((record) => record.addresses)
      .filter((address) => address.direction === direction && address.values[2] > 0)
      .sort((a, b) => a.values[0] - b.values[0]);
    const primary = input === (direction === 'input');
    const required = primary || (!input && ha);
    const label = (direction === 'input' ? 'I' : 'Q') + ' 区';
    if (!required && !addresses.length) continue;
    if (!required) throw new Error('模板额外占用 ' + label + '，项目没有对应地址范围');
    if (!addresses.length) throw new Error('模板缺少 ' + label + ' ADDRESS');
    const start = primary ? slot.startAddress : slot.iStartAddress;
    const end = primary ? slot.endAddress : slot.iEndAddress;
    const length = getRangeLength(start, end, label);
    const base = addresses[0].values[0];
    let limit = base;
    for (const address of addresses) {
      const [offset, , count] = address.values;
      if (offset > limit) throw new Error('模板 ' + label + ' 地址范围不连续');
      limit = Math.max(limit, offset + count);
      assigned.set(address, start + offset - base);
    }
    if (limit - base !== length) {
      throw new Error('模板 ' + label + '占 ' + (limit - base) + ' 字节，项目槽位需要 ' + length + ' 字节');
    }
  }
  return assigned;
}

export function generateStep7Cfg(
  sourceText: string,
  parsed: ParsedStep7Cfg,
  config: PLCConfig,
  stationKey: string,
): Step7CfgGenerationResult {
  if (!parsed.fileVersion || !parsed.stationName) throw new Error('请提供含 FILEVERSION 和 STATION 的完整 HW Config CFG 模板。');
  const stations = getStep7CfgStationTemplates(parsed);
  const master = stations.find((group) => group.key === stationKey);
  if (!master) throw new Error('请从 CFG 模板中选择一个完整的 IOSUBSYSTEM / IOADDRESS 从站。');
  const heads = master.records.filter((record) => record.slot === undefined);
  const system = parsed.records.find((record) => record.systemId === master.systemId && record.ioAddress === undefined);
  if (heads.length !== 1 || !heads[0].mlfb || !heads[0].moduleName || !system) {
    throw new Error('所选母版须包含唯一从站头、型号、名称及对应的 IOSUBSYSTEM 网络定义。');
  }
  const [head] = heads;
  // Prefer the selected station. Other examples must belong to the same station model and I/O system.
  const compatible = [master, ...stations.filter((group) => group !== master && group.systemId === master.systemId
    && group.records.some((record) => record.slot === undefined && record.mlfb === head.mlfb && record.version === head.version))];
  const templates = compatible.flatMap((group) => group.slots.flatMap((record) => {
    const kind = record.subslot === undefined ? readModuleKind(record) : undefined;
    return kind && record.mlfb && record.slot !== undefined ? [{
      ...kind, group, slot: record.slot, record, records: group.slots.filter((item) => item.slot === record.slot),
    }] : [];
  }));
  const masterIoSlots = new Set(templates.filter((item) => item.group === master).map((item) => item.slot));
  const shell = master.records.filter((record) => record.slot === undefined || !masterIoSlots.has(record.slot));
  const dp = /PROFIBUS/i.test(system.rawText)
    || shell.some((record) => /^[ \t]*PROFIBUSADDRESS[ \t]+"/im.test(record.rawText));
  const useConfiguredDp = getStationProtocol(config) === 'profibus';
  if (useConfiguredDp && !dp) throw new Error('当前项目使用 PROFIBUS，请选择 PROFIBUS 从站母版。');
  if (useConfiguredDp) getValidatedStationCommunication(config);
  if (!dp && (config.slaveType === 'ET200SP-HA' || /^R1:/i.test(head.mlfb) || /^[ \t]*REDUNDANT[ \t]*$/im.test(head.rawText))) {
    validateHaTemplateSubnet([master, ...stations.filter((group) =>
      group !== master && group.systemId === master.systemId && isRedundantStep7CfgStation(group))]);
  }
  const unknown = shell.find((record) => record.addresses.some((address) => address.values[2] > 0));
  if (unknown) {
    throw new Error('从站母版的 ' + describeStep7CfgRecord(unknown) + '（' + unknown.moduleName + '）占用 I/O 地址。请在模块名称中注明类型和点数，例如 DI16 或 AQ 4。');
  }
  const shellSlots = new Set(shell.flatMap((record) => record.slot === undefined ? [] : [record.slot]));
  const firstIoSlot = Math.min(...(masterIoSlots.size ? masterIoSlots : templates.map((item) => item.slot)));
  const plans = config.cabinets.filter((cabinet) => !cabinet.isCPUOnly)
    .flatMap((cabinet) => cabinet.stations.map((station, stationIndex) => {
      let targetSlot = firstIoSlot;
      const slots = station.slots.filter((slot) => !isCommunicationModule(slot.moduleType)).sort((a, b) => a.slotNumber - b.slotNumber);
      if (new Set(slots.map((slot) => slot.slotNumber)).size !== slots.length
        || slots.some((slot) => !Number.isSafeInteger(slot.slotNumber) || slot.slotNumber < 0)) {
        throw new Error(cabinet.name + ' / ' + station.name + ' 的项目 I/O 槽位无效或重复。');
      }
      const modules = slots.map((slot) => {
        const points = getConfiguredPoints(slot, config);
        const label = cabinet.name + ' / ' + station.name + ' / 槽位 ' + slot.slotNumber + '（' + slot.moduleType + ' ' + points + ' 点）';
        const matches = templates.filter((item) => item.ioType === slot.moduleType);
        const matchingPoints = matches.filter((item) => item.points === points);
        if (!matchingPoints.length) {
          if (!matches.length) throw new Error(label + ' 缺少该类型的模块母版。请在同型号从站中添加对应模块。');
          const available = [...new Set(matches.map((item) => item.points))].sort((a, b) => a - b);
          throw new Error(label + ' 模块点数不匹配，模板提供 ' + available.join('、') + ' 点。');
        }
        const errors: string[] = [];
        for (const candidate of matchingPoints) {
          try {
            const addressStarts = readModuleAddressStarts(candidate.records, slot, config);
            while (shellSlots.has(targetSlot)) targetSlot++;
            return { candidate, addressStarts, slotNumber: targetSlot++ };
          } catch (error) {
            errors.push(candidate.record.mlfb + ' ' + (error instanceof Error ? error.message : String(error)));
          }
        }
        throw new Error(label + ' 地址规格不匹配：' + [...new Set(errors)].join('；') + '。');
      });
      const name = getCfgName(cabinet.name) + (cabinet.stations.length > 1 ? '-' + (stationIndex + 1) : '');
      const configuredNumbers = useConfiguredDp
        ? station.slots.filter((slot) => slot.moduleType === 'IM' && slot.stationNumber !== undefined) : [];
      if (configuredNumbers.length > 1) throw new Error(cabinet.name + ' / ' + station.name + ' 对应一个 CFG 从站，请仅填写一个 PROFIBUS 站号。');
      return { name, modules, stationNumber: configuredNumbers[0]?.stationNumber };
    }));
  if (!plans.length) throw new Error('当前 PLC 配置没有可组态的盘柜站点。');
  if (plans.some(({ name }) => !name) || new Set(plans.map(({ name }) => name.toUpperCase())).size !== plans.length) {
    throw new Error('盘柜名称转换后为空或重复，无法为生成的从站命名。');
  }

  const newline = getLineEnding(sourceText);
  const edits = master.records.map((record) => ({ start: record.start, end: record.end, replacement: '' }));
  const outer = applyCfgEdits(sourceText, edits);
  const retained = parsed.ioAddressGroups.filter((group) => group !== master && group.systemId === master.systemId);
  const busyIoAddresses = new Set(retained.map((group) => group.ioAddress));
  if (dp) {
    const controllers = new RegExp('^[ \\t]*CONTROLLER[ \\t]+IOSUBSYSTEM[ \\t]+' + master.systemId + '\\b[^\\r\\n]*\\bIOADDRESS[ \\t]+(\\d+)', 'gim');
    for (const [, address] of sourceText.matchAll(controllers)) busyIoAddresses.add(Number(address));
  }
  const configuredAddresses = new Set(plans.flatMap(({ stationNumber }) => stationNumber === undefined ? [] : [stationNumber]));
  const occupiedIps = new Set([...outer.matchAll(/^[ \t]*IPADDRESS[ \t]+"([0-9a-f]{8})"/gim)].map((match) => parseInt(match[1], 16)));
  const occupiedNames = new Set([...outer.matchAll(/^[ \t]*(?:DEVICE_NAME|RED_DEVICE_NAME)[ \t]+"([^"]+)"/gim)].map((match) => match[1].toLowerCase()));
  const retainedAddresses = [...outer.matchAll(/^[ \t]*ADDRESS[ \t]+(\d+)[ \t]*,[ \t]*\d+[ \t]*,[ \t]*(\d+)[ \t]*,/gim)];
  const diagnosticAddresses = new Set(retainedAddresses.filter((match) => Number(match[2]) === 0).map((match) => Number(match[1])));
  const activeRanges = [
    ...retainedAddresses.filter((match) => Number(match[2]) > 0).map((match) => ({ from: Number(match[1]), length: Number(match[2]) })),
    ...plans.flatMap(({ modules }) => modules.flatMap(({ addressStarts }) => [...addressStarts]
      .map(([range, from]) => ({ from, length: range.values[2] })))),
  ];
  const reserveDiagnostic = (start: number) => {
    let address = start;
    while (address >= 0 && (diagnosticAddresses.has(address)
      || activeRanges.some(({ from, length }) => address >= from && address < from + length))) address--;
    if (address < 0) throw new Error('CFG 模板没有足够的空闲诊断地址，请调整模板。');
    diagnosticAddresses.add(address);
    return address;
  };

  const generatedSlots = new Set<string>();
  const generatedStations = new Map<string, string>();
  const blocks: string[] = [];
  let nextAddress = master.ioAddress;
  for (const { name, modules, stationNumber } of plans) {
    while (stationNumber === undefined && (busyIoAddresses.has(nextAddress) || configuredAddresses.has(nextAddress))) nextAddress++;
    const ioAddress = stationNumber ?? nextAddress++;
    if (busyIoAddresses.has(ioAddress)) throw new Error(name + ' 的 PROFIBUS 站号 ' + ioAddress + ' 已被模板保留设备占用。');
    if (ioAddress < (dp ? 0 : 1) || ioAddress > (dp ? 125 : 255)) throw new Error('从站 IOADDRESS 超出模板网络可用范围。');
    generatedStations.set(master.systemId + ':' + ioAddress, name);
    const deviceNames = new Map<string, string>();
    const stationInterfaces = shell.filter((record) => record.slot !== undefined && record.subslot === undefined
      && (readCfgIp(record.rawText) || /^[ \t]*PROFIBUSADDRESS[ \t]+"/im.test(record.rawText)));
    const clone = (record: Step7CfgRecord, slot: number | undefined, starts?: Map<Step7CfgAddress, number>) => {
      const addressEdits = record.addresses.map((address) => {
        const length = address.values[2];
        return { start: address.lineStart, end: address.lineEnd, replacement: getUpdatedAddressLine(record.rawText, address,
          length ? starts!.get(address)! : reserveDiagnostic(address.values[0]), length) };
      });
      let raw = patchTemplateLocation({ ...record, rawText: applyCfgEdits(record.rawText, addressEdits) }, ioAddress, slot);
      const interfaceIndex = stationInterfaces.indexOf(record);
      if (record.moduleName && (record === head || interfaceIndex >= 0)) {
        const label = record === head ? name : name + '-IM' + (interfaceIndex + 1);
        raw = raw.replace(/^([^\r\n]*,[ \t]*)"[^"\r\n]*"([ \t]*)(?=\r|\n|$)/, (_, prefix, trailing) => prefix + '"' + label + '"' + trailing);
      }
      if (dp) raw = raw.replace(/^([ \t]*PROFIBUSADDRESS[ \t]+)"(\d+)"/gim,
        (match, prefix, address) => Number(address) === master.ioAddress ? prefix + '"' + ioAddress + '"' : match);
      const ip = readCfgIp(raw);
      if (ip && !/^[ \t]*IPACTIVE[ \t]+"0"/im.test(raw)) {
        const maskText = raw.match(/^[ \t]*SUBNETMASK[ \t]+"([0-9a-f]{8})"/im)?.[1];
        if (!maskText) throw new Error('从站母版的 IPADDRESS 缺少有效 SUBNETMASK。');
        const mask = parseInt(maskText, 16);
        const network = (ip & mask) >>> 0;
        const broadcast = network + 0xffffffff - mask;
        let next = ip;
        while (next < broadcast && occupiedIps.has(next)) next++;
        if (next <= network || next >= broadcast) throw new Error('从站 ' + name + ' 在模板子网中没有可用 IP。');
        occupiedIps.add(next);
        raw = raw.replace(/^([ \t]*IPADDRESS[ \t]+)"[0-9a-f]{8}"/im, (_, prefix) => prefix + '"' + next.toString(16).padStart(8, '0').toUpperCase() + '"');
      }
      return raw.replace(/^([ \t]*(?:DEVICE_NAME|RED_DEVICE_NAME)[ \t]+)"([^"]+)"/gim, (_, prefix, oldName: string) => {
        const key = oldName.toLowerCase();
        let device = deviceNames.get(key);
        if (!device) {
          device = getProfinetDeviceName(name + '-' + ioAddress + 'd' + (deviceNames.size + 1));
          if (occupiedNames.has(device)) throw new Error('生成的 PROFINET 设备名 ' + device + ' 与其他设备重复。');
          deviceNames.set(key, device);
          occupiedNames.add(device);
        }
        return prefix + '"' + device + '"';
      }).trimEnd();
    };
    blocks.push(...shell.filter((record) => record.slot === undefined).map((record) => clone(record, record.slot)));
    const positioned = [
      ...shell.flatMap((record) => record.slot === undefined ? [] : [{ slot: record.slot, record, starts: undefined }]),
      ...modules.flatMap(({ candidate, addressStarts, slotNumber }) => {
        generatedSlots.add(master.systemId + ':' + ioAddress + ':' + slotNumber);
        return candidate.records.map((record) => ({ slot: slotNumber, record, starts: addressStarts }));
      }),
    ].sort((a, b) => a.slot - b.slot || (a.record.subslot ?? -1) - (b.record.subslot ?? -1));
    blocks.push(...positioned.map(({ record, slot, starts }) => clone(record, slot, starts)));
  }
  edits[0].replacement = blocks.join(newline + newline) + newline;
  const text = applyCfgEdits(sourceText, edits);
  const output = parseStep7Cfg(text);
  for (const [key, name] of generatedStations) {
    const records = output.ioAddressGroups.find((group) => group.key === key)?.records ?? [];
    const locations = new Set(records.map(({ slot, subslot }) => slot + ':' + subslot));
    if (locations.size !== records.length || records.filter((record) => record.slot === undefined && record.moduleName === name).length !== 1) {
      throw new Error('回读 CFG 时发现从站 ' + name + ' 缺失或槽位重复。');
    }
  }
  const moduleCount = plans.reduce((count, plan) => count + plan.modules.length, 0);
  validateGeneratedIO(output, generatedSlots, moduleCount);
  const stationName = getCfgName(config.plcModel) || getCfgName(config.projectName) || parsed.stationName;
  return { text, moduleCount, stationCount: plans.length, stationName };
}

export function describeStep7CfgRecord(record: Step7CfgRecord): string {
  if (record.subslot !== undefined) return `SLOT ${record.slot}, SUBSLOT ${record.subslot}`;
  if (record.slot !== undefined) return `SLOT ${record.slot}`;
  if (record.ioAddress !== undefined) return `IOADDRESS ${record.ioAddress}`;
  return `IOSUBSYSTEM ${record.systemId}`;
}
