import React, { useEffect, useMemo, useRef, useState } from 'react';
import { STEP7_BLOCKS, renumberStep7Call, renumberStep7Function } from './Step7BlockNumbers';
import * as XLSX from 'xlsx-js-style';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Play,
  Trash2,
} from 'lucide-react';
import type { DeviceTypeConfig, PresetPointConfig } from '../../types';
import { PRESET_DEVICE_TYPES } from '../../types';
import { useConfigStore } from '../../store/configStore';
import { generateDevicePoints } from '../../export/tools/TagNameGenerator';
import {
  IO_DETAIL_COLUMNS,
  IO_WORKBOOK_TEMPLATE,
  isIODetailHeaderRow,
  validateIOWorkbookTemplate,
} from '../../export/template/WorkbookTemplateContract';
import {
  getExcelCellString,
  hasExcelCellStrikethrough,
  restoreImportedStrikethrough,
} from '../../export/tools/ExcelCellUtils';
import { Step7IOListPicker, type Step7IOListSelection, getStep7IOAllowedSheets, getStep7IOPLCOptions } from './Step7IOListContext';

type LauOutputSignal = 'G' | 'Y' | 'R' | 'BUZZER';

interface LauCommunicationItem {
  id: string;
  tag: string;
  cancelled: boolean;
}

interface LauPointDefinition {
  signal: LauOutputSignal;
  tagSuffix: string;
  descriptionSuffix: string;
}

interface LauPresetDefinition {
  name: string;
  outputPoints: LauPointDefinition[];
  testTagSuffix: string;
}

interface LauIoItem {
  id: string;
  tag: string;
  description: string;
  addresses: Partial<Record<LauOutputSignal, string>>;
  testAddress?: string;
}

interface NetworkBlock {
  start: number;
  end: number;
  id: string;
  callNumber?: number;
  dbNumber?: number;
}

interface ProcessResult {
  text: string;
  warnings: string[];
  updated: number;
  added: number;
  removed: number;
}

const DEVICE_TOKEN = '__LAU_DEVICE__';
const DESCRIPTION_TOKEN = '__LAU_DESCRIPTION__';
const LAU_ID_PATTERN = /^LAU\d{3}$/i;

function getDefaultLauDevice(): DeviceTypeConfig {
  const device = PRESET_DEVICE_TYPES.find((item) => item.name === 'LAU');
  if (!device) throw new Error('系统缺少 LAU 设备类型配置');
  return device;
}

function findCurrentPresetName(device: DeviceTypeConfig): string {
  return device.presetConfigs.find((preset) =>
    preset.diPoints === device.diPoints
    && preset.doPoints === device.doPoints
    && preset.aiPoints === device.aiPoints
    && preset.aoPoints === device.aoPoints
  )?.name || device.presetConfigs[0]?.name || '';
}

export function createPresetDefinition(device: DeviceTypeConfig, preset: PresetPointConfig): LauPresetDefinition {
  const presetDevice: DeviceTypeConfig = {
    ...device,
    name: 'LAU',
    isCustom: false,
    customPoints: undefined,
    diPoints: preset.diPoints,
    doPoints: preset.doPoints,
    aiPoints: preset.aiPoints,
    aoPoints: preset.aoPoints,
  };
  const outputPoints = generateDevicePoints(DEVICE_TOKEN, presetDevice, DESCRIPTION_TOKEN)
    .filter((point) => point.ioType === 'DO')
    .map((point): LauPointDefinition => {
      const tagSuffix = point.tagName.slice(DEVICE_TOKEN.length);
      const descriptionSuffix = point.comment.slice(DESCRIPTION_TOKEN.length);
      let signal: LauOutputSignal;
      if (tagSuffix === '_G') signal = 'G';
      else if (tagSuffix === '_Y') signal = 'Y';
      else if (tagSuffix === '_R' || tagSuffix === '_R_BZ') signal = 'R';
      else if (tagSuffix === '_BZ') signal = 'BUZZER';
      else throw new Error(`LAU 预设“${preset.name}”包含无法识别的点位后缀：${tagSuffix}`);
      return { signal, tagSuffix, descriptionSuffix };
    });

  const testDevice = PRESET_DEVICE_TYPES.find((item) => item.name === 'TEST');
  const testPoint = testDevice
    ? generateDevicePoints(DEVICE_TOKEN, testDevice, DESCRIPTION_TOKEN).find((point) => point.ioType === 'DI')
    : undefined;
  if (!testPoint) throw new Error('系统缺少 LAU 测试按钮点位配置');

  return {
    name: preset.name,
    outputPoints,
    testTagSuffix: testPoint.tagName.slice(DEVICE_TOKEN.length),
  };
}

export function readCommunication(workbook: XLSX.WorkBook): Map<string, LauCommunicationItem> {
  const sheetNames = workbook.SheetNames.filter((name) => name.trim().toUpperCase().startsWith('LAU'));
  if (!sheetNames.length) throw new Error('通讯点表中未找到以 LAU 开头的工作表');

  const result = new Map<string, LauCommunicationItem>();
  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (getExcelCellString(sheet?.B2) !== 'IO-LIST-Tagname' || getExcelCellString(sheet?.C2) !== 'PLC-Tagname') {
      throw new Error(`${sheetName} 表头错误：B2 必须为 IO-LIST-Tagname，C2 必须为 PLC-Tagname`);
    }
    const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
    for (let row = 2; row <= range.e.r; row++) {
      const idCell = sheet[XLSX.utils.encode_cell({ r: row, c: 2 })];
      const tagCell = sheet[XLSX.utils.encode_cell({ r: row, c: 1 })];
      const rawId = getExcelCellString(idCell);
      if (!rawId) continue;
      if (!LAU_ID_PATTERN.test(rawId)) {
        if (/^LAU/i.test(rawId)) throw new Error(`${sheetName}!C${row + 1} 的 PLC-Tagname「${rawId}」格式错误，应为 LAU 加三位编号`);
        continue;
      }
      const id = rawId.toUpperCase();
      if (result.has(id)) throw new Error(`通讯点表 PLC-Tagname 重复：${id}`);
      const tag = getExcelCellString(tagCell);
      result.set(id, { id, tag, cancelled: !tag || hasExcelCellStrikethrough(tagCell) });
    }
  }

  if (!result.size) throw new Error('通讯点表 C 列未找到 LAU001、LAU002 等 PLC-Tagname');
  const numbers = [...result.keys()].map((id) => Number(id.slice(3))).sort((a, b) => a - b);
  for (let index = 0; index < numbers.length; index++) {
    if (numbers[index] !== index + 1) {
      throw new Error('通讯点表 C 列 LAU 编号必须从 LAU001 开始连续，不能缺少中间编号');
    }
  }

  const activeTags = new Map<string, string>();
  for (const item of result.values()) {
    if (item.cancelled) continue;
    const existingId = activeTags.get(item.tag);
    if (existingId) throw new Error(`通讯点表 IO-LIST-Tagname 重复：${item.tag}（${existingId}、${item.id}）`);
    activeTags.set(item.tag, item.id);
  }
  return result;
}

function formatDbxAddress(db: number, value: string, zone: 'I' | 'Q'): string {
  const match = value.trim().match(new RegExp(`^${zone}(\\d+)\\.(\\d+)$`, 'i'));
  if (!match || Number(match[2]) > 7) {
    throw new Error(`IO 地址格式错误：${value}，必须为 ${zone}字节.位 的绝对地址`);
  }
  return `DB${db}.DBX${match[1].padStart(5, ' ')}.${match[2]}`;
}

function stripDescriptionSuffix(description: string, suffix: string): string {
  const normalized = description.trim().replace(/[\r\n]/g, '');
  return suffix && normalized.endsWith(suffix)
    ? normalized.slice(0, normalized.length - suffix.length).trimEnd()
    : normalized;
}

export function readIo(
  workbook: XLSX.WorkBook,
  communication: Map<string, LauCommunicationItem>,
  preset: LauPresetDefinition,
  allowedSheets?: Set<string>,
): { items: Map<string, LauIoItem>; warnings: string[]; matchedPoints: number } {
  const templateErrors = validateIOWorkbookTemplate(workbook);
  if (templateErrors.length) throw new Error(`IO-List 格式与预定义格式不一致：\n${templateErrors.join('\n')}`);

  const activeItems = [...communication.values()].filter((item) => !item.cancelled);
  const expectedTags = new Map<string, { id: string; signal?: LauOutputSignal; descriptionSuffix?: string; isTest?: boolean }>();
  const items = new Map<string, LauIoItem>();
  for (const communicationItem of activeItems) {
    items.set(communicationItem.id, {
      id: communicationItem.id,
      tag: communicationItem.tag,
      description: '',
      addresses: {},
    });
    for (const point of preset.outputPoints) {
      expectedTags.set(`${communicationItem.tag}${point.tagSuffix}`, {
        id: communicationItem.id,
        signal: point.signal,
        descriptionSuffix: point.descriptionSuffix,
      });
    }
    expectedTags.set(`${communicationItem.tag}${preset.testTagSuffix}`, {
      id: communicationItem.id,
      isTest: true,
    });
  }

  const descriptions = new Map<string, Set<string>>();
  const matchedTags = new Set<string>();
  const cancelledTags = new Set<string>();
  for (const sheetName of workbook.SheetNames) {
    if (IO_WORKBOOK_TEMPLATE.fixedSheets.includes(sheetName as typeof IO_WORKBOOK_TEMPLATE.fixedSheets[number])) continue;
    if (allowedSheets && !allowedSheets.has(sheetName)) continue;
    const sheet = workbook.Sheets[sheetName];
    if (!sheet?.['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    for (let row = range.s.r; row <= range.e.r; row++) {
      if (isIODetailHeaderRow(sheet, row)) continue;
      const cell = (column: number) => sheet[XLSX.utils.encode_cell({ r: row, c: column })];
      const tagName = getExcelCellString(cell(IO_DETAIL_COLUMNS.tagName.index));
      const expected = expectedTags.get(tagName);
      if (!expected) continue;
      const cancelled = Array.from(
        { length: IO_DETAIL_COLUMNS.equipmentId.index - IO_DETAIL_COLUMNS.tagName.index + 1 },
        (_, offset) => cell(IO_DETAIL_COLUMNS.tagName.index + offset),
      ).some(hasExcelCellStrikethrough);
      if (cancelled) {
        cancelledTags.add(tagName);
        continue;
      }
      if (matchedTags.has(tagName)) throw new Error(`IO-List 点位重复：${tagName}`);

      const item = items.get(expected.id)!;
      const equipmentId = getExcelCellString(cell(IO_DETAIL_COLUMNS.equipmentId.index));
      if (equipmentId !== item.tag) {
        throw new Error(`IO-List 中 ${tagName} 的 Equipment ID 应为 ${item.tag}，实际为 ${equipmentId || '空'}`);
      }
      const address = getExcelCellString(cell(IO_DETAIL_COLUMNS.ioAddress.index));
      if (expected.isTest) {
        item.testAddress = formatDbxAddress(3, address, 'I');
      } else if (expected.signal) {
        item.addresses[expected.signal] = formatDbxAddress(4, address, 'Q');
        const description = stripDescriptionSuffix(
          getExcelCellString(cell(IO_DETAIL_COLUMNS.description.index)),
          expected.descriptionSuffix || '',
        );
        if (description) {
          const values = descriptions.get(expected.id) || new Set<string>();
          values.add(description);
          descriptions.set(expected.id, values);
        }
      }
      matchedTags.add(tagName);
    }
  }

  const missing: string[] = [];
  const warnings: string[] = [];
  for (const item of items.values()) {
    for (const point of preset.outputPoints) {
      if (!item.addresses[point.signal]) {
        const tagName = `${item.tag}${point.tagSuffix}`;
        missing.push(`${item.id} 缺少 ${point.signal} 点位 ${tagName}${cancelledTags.has(tagName) ? '（已删除线取消）' : ''}`);
      }
    }
    const values = [...(descriptions.get(item.id) || [])];
    item.description = values[0] || item.tag;
    if (values.length > 1) warnings.push(`${item.id} 的点位 Description 排除后不一致，网络标题采用“${item.description}”`);
    if (!item.testAddress) warnings.push(`${item.id} 未找到 TEST DI 点位，TEST_DI 将回退为 DB5.DBX 0.0`);
  }
  if (missing.length) {
    throw new Error(`所选 LAU 预设“${preset.name}”的 IO 点位不完整，已中止生成：\n${missing.slice(0, 20).join('\n')}${missing.length > 20 ? `\n...其余 ${missing.length - 20} 项` : ''}`);
  }
  return { items, warnings, matchedPoints: matchedTags.size };
}

function findNetworks(lines: string[]): NetworkBlock[] {
  const blocks: NetworkBlock[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (!/^NETWORK\s*$/i.test(lines[index].trim())) continue;
    let end = index + 1;
    while (end < lines.length && !/^NETWORK\s*$/i.test(lines[end].trim()) && !/^END_FUNCTION\s*$/i.test(lines[end].trim())) end++;
    const body = lines.slice(index, end).join('\n');
    const callHeader = body.match(/CALL\s+FC\s+(200|201)\b/i);
    if (!callHeader) {
      blocks.push({ start: index, end, id: '' });
      index = end - 1;
      continue;
    }
    const call = body.match(/CALL\s+FC\s+(200|201)\s*\(([\s\S]*?)\);/i);
    if (!call) throw new Error(`源码第 ${index + 1} 行的 LAU CALL FC${callHeader[1]} 参数块不完整`);
    const reference = call[2].match(/LAU\s*:=\s*DB(\d+)\.([A-Za-z0-9_]+)/i);
    if (!reference || !LAU_ID_PATTERN.test(reference[2])) {
      throw new Error(`源码第 ${index + 1} 行的 CALL FC${call[1]} 缺少有效的 LAU := DB号.LAU编号 参数`);
    }
    blocks.push({ start: index, end, id: reference[2].toUpperCase(), callNumber: Number(call[1]), dbNumber: Number(reference[1]) });
    index = end - 1;
  }
  return blocks;
}

export function getStructureAddress(id: string, signal: 'G' | 'BUZZER'): string {
  const number = Number(id.slice(3));
  const gTotalBits = (32 + (number - 1) * 18) * 8 + 6;
  const totalBits = signal === 'G' ? gTotalBits : gTotalBits + 12;
  return `DB${STEP7_BLOCKS.lau.db}.DBX${String(Math.floor(totalBits / 8)).padStart(5, ' ')}.${totalBits % 8}`;
}

function replaceOutputParameter(block: string, id: string, signal: LauOutputSignal, address: string): string {
  const pattern = new RegExp(`(^\\s*${signal}\\s*:=\\s*)DB\\d+\\.DBX\\s+\\d+\\.\\d+(\\s*,\\s*$)`, 'im');
  if (!pattern.test(block)) throw new Error(`${id} 网络的 ${signal} 参数不是 DBx.DBX 字节.位 绝对地址`);
  return block.replace(pattern, `$1${address}$2`);
}

function replaceTestAddress(block: string, id: string, address: string, testNormallyClosed: boolean): string {
  const pattern = /^(\s*)(?:A|AN)(\s+)DB\d+\.DBX\s+\d+\.\d+(\s*;\s*\n\s*=\s*L\s+0\.5\s*;)/im;
  if (!pattern.test(block)) throw new Error(`${id} 网络缺少写入 L 0.5 的 TEST_DI 绝对地址输入`);
  return block.replace(pattern, `$1${testNormallyClosed ? 'AN' : 'A'}$2${address}$3`);
}

function updateNetwork(
  network: string,
  id: string,
  item: LauIoItem,
  preset: LauPresetDefinition,
  testNormallyClosed: boolean,
): string {
  let updated = network;
  const title = `${id}${item.description ? `  //${item.description}` : ''}`;
  if (!/^TITLE\s*=.*$/im.test(updated)) throw new Error(`${id} 网络缺少 TITLE`);
  updated = updated.replace(/^TITLE\s*=.*$/im, `TITLE =${title}`);
  updated = replaceTestAddress(updated, id, item.testAddress || 'DB5.DBX    0.0', testNormallyClosed);

  const pointBySignal = new Map(preset.outputPoints.map((point) => [point.signal, point]));
  for (const signal of ['G', 'Y', 'R', 'BUZZER'] as const) {
    const point = pointBySignal.get(signal);
    const address = point ? item.addresses[signal] : (signal === 'G' || signal === 'BUZZER' ? getStructureAddress(id, signal) : undefined);
    if (!address) throw new Error(`${id} 无法确定 ${signal} 地址`);
    updated = replaceOutputParameter(updated, id, signal, address);
  }

  const lauPattern = /(LAU\s*:=\s*)DB\d+\.[A-Za-z0-9_]+(\s*\);)/i;
  if (!lauPattern.test(updated)) throw new Error(`${id} 网络缺少 LAU := DBx.LAUxxx 参数`);
  return renumberStep7Call(updated, STEP7_BLOCKS.lau.inner, STEP7_BLOCKS.lau.legacyInner)
    .replace(lauPattern, (_match, prefix, suffix) => `${prefix}DB${STEP7_BLOCKS.lau.db}.${id}${suffix}`);
}

export function processSource(
  source: string,
  communication: Map<string, LauCommunicationItem>,
  items: Map<string, LauIoItem>,
  preset: LauPresetDefinition,
  testNormallyClosed = false,
): ProcessResult {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  if (lines.filter((line) => /^\s*BEGIN\s*$/i.test(line)).length !== 1
    || lines.filter((line) => /^\s*END_FUNCTION\s*$/i.test(line)).length !== 1) {
    throw new Error('STL 源文件必须且只能包含一个 BEGIN 和一个 END_FUNCTION');
  }
  const outerFunctions = lines.filter((line) => /^\s*FUNCTION\s+FC\s+\d+\s*:/i.test(line));
  if (outerFunctions.length !== 1) throw new Error('LAU 源码必须且只能包含一个外层 FUNCTION FC');
  const networks = findNetworks(lines);
  const lauNetworks = networks.filter((network) => LAU_ID_PATTERN.test(network.id));
  if (!lauNetworks.length) throw new Error('STL 源文件中未找到包含 CALL FC 200（或旧 FC 201）和 LAU := DBx.LAUxxx 的网络');

  const duplicateIds = lauNetworks.map((network) => network.id).filter((id, index, all) => all.indexOf(id) !== index);
  if (duplicateIds.length) throw new Error(`STL 源文件 LAU 网络重复：${[...new Set(duplicateIds)].join('、')}`);

  const activeIds = [...communication.values()]
    .filter((item) => !item.cancelled)
    .map((item) => item.id);
  const activeSet = new Set(activeIds);
  const existingSet = new Set(lauNetworks.map((network) => network.id));
  const output: string[] = lines.slice(0, networks[0].start);
  let templateNetwork = '';
  let updatedCount = 0;
  let removedCount = 0;

  for (const network of networks) {
    const block = lines.slice(network.start, network.end).join(newline);
    if (!LAU_ID_PATTERN.test(network.id)) {
      output.push(...block.split(newline));
      continue;
    }
    if (!templateNetwork) templateNetwork = block;
    if (!activeSet.has(network.id)) {
      removedCount++;
      continue;
    }
    const item = items.get(network.id);
    if (!item) throw new Error(`${network.id} 未找到 IO-List 数据`);
    output.push(...updateNetwork(block, network.id, item, preset, testNormallyClosed).split(newline));
    updatedCount++;
  }

  let addedCount = 0;
  for (const id of activeIds.filter((value) => !existingSet.has(value))) {
    const item = items.get(id);
    if (!item) throw new Error(`${id} 未找到 IO-List 数据，无法扩展网络`);
    output.push(...updateNetwork(templateNetwork, id, item, preset, testNormallyClosed).split(newline));
    addedCount++;
  }
  output.push(...lines.slice(networks[networks.length - 1].end));

  const rendered = renumberStep7Function(output.join(newline), STEP7_BLOCKS.lau.outer);
  if (!new RegExp(`^\\s*FUNCTION\\s+FC\\s+${STEP7_BLOCKS.lau.outer}\\s*:`, 'im').test(rendered)) {
    throw new Error(`LAU 输出外层编号必须为 FC${STEP7_BLOCKS.lau.outer}`);
  }
  for (const network of findNetworks(rendered.split(/\r?\n/))) {
    if (!LAU_ID_PATTERN.test(network.id)) continue;
    if (network.callNumber !== STEP7_BLOCKS.lau.inner || network.dbNumber !== STEP7_BLOCKS.lau.db) {
      throw new Error(`${network.id} 输出编号不一致：要求 CALL FC${STEP7_BLOCKS.lau.inner} 和 DB${STEP7_BLOCKS.lau.db} 结构体引用`);
    }
  }

  return {
    text: rendered,
    warnings: [],
    updated: updatedCount,
    added: addedCount,
    removed: removedCount,
  };
}

export const LAUSyncTool: React.FC = () => {
  const configuredLauDevice = useConfigStore((state) => state.deviceTypes.find((item) => item.name === 'LAU'));
  const lauDevice = configuredLauDevice || getDefaultLauDevice();
  const currentPresetName = useMemo(() => findCurrentPresetName(lauDevice), [lauDevice]);
  const [selectedPresetName, setSelectedPresetName] = useState(currentPresetName);
  const sourceRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLInputElement>(null);
  const ioRef = useRef<HTMLInputElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [testNormallyClosed, setTestNormallyClosed] = useState(false);
  const [ioSelection, setIoSelection] = useState<Step7IOListSelection>({ options: [], selectedIndex: 0 });

  useEffect(() => setSelectedPresetName(currentPresetName), [currentPresetName]);

  const readSource = async () => {
    if (mode === 'paste') {
      const text = pasteRef.current?.value || '';
      if (!text) throw new Error('请先粘贴 STL 源码');
      return text;
    }
    const file = sourceRef.current?.files?.[0];
    if (!file) throw new Error('请选择 STL 源码文件');
    return file.text();
  };

  const process = async () => {
    setError('');
    setLogs([]);
    setCopied(false);
    try {
      const tableFile = tableRef.current?.files?.[0];
      const ioFile = ioRef.current?.files?.[0];
      if (!tableFile || !ioFile) throw new Error('请选择 STEP7 通讯点表和 IO-List Excel');
      const preset = lauDevice.presetConfigs.find((item) => item.name === selectedPresetName);
      if (!preset) throw new Error('请选择有效的 LAU 预设配置');
      const presetDefinition = createPresetDefinition(lauDevice, preset);

      const communicationWorkbook = XLSX.read(await tableFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(communicationWorkbook);
      const ioWorkbook = XLSX.read(await ioFile.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(ioWorkbook);
      const communication = readCommunication(communicationWorkbook);
      const effectiveSelection = ioSelection.options.length ? ioSelection : { options: getStep7IOPLCOptions(ioWorkbook), selectedIndex: 0 };
      if (effectiveSelection.error) throw new Error(effectiveSelection.error);
      const ioResult = readIo(ioWorkbook, communication, presetDefinition, getStep7IOAllowedSheets(ioWorkbook, effectiveSelection));
      const processed = processSource(await readSource(), communication, ioResult.items, presetDefinition, testNormallyClosed);
      const activeCount = [...communication.values()].filter((item) => !item.cancelled).length;
      setResult(processed.text);
      setLogs([
        `LAU 预设：${presetDefinition.name}`,
        `读取通讯点 ${communication.size} 条（有效 ${activeCount}，删除/取消 ${communication.size - activeCount}）`,
        `匹配 IO 点位 ${ioResult.matchedPoints} 个`,
        `更新网络 ${processed.updated} 个，扩展 ${processed.added} 个，删除 ${processed.removed} 个`,
        ...ioResult.warnings,
        ...processed.warnings,
      ]);
    } catch (caught) {
      setResult('');
      setError(caught instanceof Error ? caught.message : 'LAU 处理失败');
    }
  };

  const clear = () => {
    [sourceRef, tableRef, ioRef].forEach((ref) => {
      if (ref.current) ref.current.value = '';
    });
    if (pasteRef.current) pasteRef.current.value = '';
    setSelectedPresetName(currentPresetName);
    setTestNormallyClosed(false);
    setResult('');
    setError('');
    setLogs([]);
    setCopied(false);
    setIoSelection({ options: [], selectedIndex: 0 });
  };

  const copy = async () => {
    await navigator.clipboard.writeText(result);
    setCopied(true);
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([result], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'LAU_FC.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="bg-gray-700/30 rounded-lg p-3 flex gap-2 text-sm text-gray-300">
        <Info size={18} className="text-orange-400 flex-shrink-0" />
        <p>仅支持绝对地址 STL。工具按所选 LAU 预设读取 IO-List 点位，更新 TITLE、TEST_DI、G/Y/R/BUZZER 和 LAU 参数；通讯表 B 列为空或带删除线的 LAU 网络会被删除。</p>
      </div>

      <div className="bg-gray-800 border border-gray-700 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="text-sm text-gray-300 whitespace-nowrap">LAU 预设配置</label>
        <select
          value={selectedPresetName}
          onChange={(event) => setSelectedPresetName(event.target.value)}
          className="w-full sm:w-56 bg-gray-900 border border-gray-600 rounded px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
        >
          {lauDevice.presetConfigs.map((preset) => <option key={preset.name} value={preset.name}>{preset.name}</option>)}
        </select>
        <span className="text-xs text-gray-400">默认跟随“设备类型配置”中 LAU 当前点数；本次处理可单独切换。</span>
        <label className="inline-flex items-center gap-2 text-sm text-gray-300 sm:ml-auto">
          <input
            type="checkbox"
            checked={testNormallyClosed}
            onChange={(event) => setTestNormallyClosed(event.target.checked)}
            className="h-4 w-4 accent-orange-500"
          />
          测试按钮常闭
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-sm text-gray-300"><FileText size={16} className="text-orange-400" />STL 源码</label>
          <div className="inline-flex bg-gray-800 border border-gray-600 rounded p-0.5">
            <button onClick={() => setMode('file')} className={`px-3 py-1 text-xs rounded ${mode === 'file' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>文件</button>
            <button onClick={() => setMode('paste')} className={`px-3 py-1 text-xs rounded ${mode === 'paste' ? 'bg-orange-500 text-white' : 'text-gray-400'}`}>粘贴</button>
          </div>
          <input ref={sourceRef} type="file" accept=".txt,.stl" className={`${mode === 'file' ? 'block' : 'hidden'} w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white`} />
          <textarea ref={pasteRef} className={`${mode === 'paste' ? 'block' : 'hidden'} w-full h-56 bg-gray-900 border border-gray-600 rounded p-3 text-xs text-gray-200 font-mono`} />
        </div>
        <div className="space-y-2">
          <label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />STEP7 通讯点表</label>
          <input ref={tableRef} type="file" accept=".xlsx,.xls" className="block w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white" />
          <p className="text-xs text-gray-500">LAU Sheet：B2=IO-LIST-Tagname，C2=PLC-Tagname。</p>
        </div>
        <div className="space-y-2">
          <Step7IOListPicker inputRef={ioRef} selection={ioSelection} onSelectionChange={setIoSelection} />
          <p className="text-xs text-gray-500">按预设点位后缀匹配 O 列 TagName，读取 J 列绝对地址和 P 列 Description。</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button onClick={clear} className="flex items-center gap-2 px-3 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white"><Trash2 size={16} />清除</button>
        <button onClick={() => void process()} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Play size={16} />生成 LAU 网络</button>
        {result && (
          <>
            <button onClick={() => void copy()} className="flex items-center gap-2 px-4 py-2 bg-gray-700 border border-gray-600 rounded text-sm text-white">{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? '已复制' : '复制'}</button>
            <button onClick={download} className="flex items-center gap-2 px-4 py-2 bg-orange-500 rounded text-sm text-white"><Download size={16} />下载 TXT</button>
          </>
        )}
      </div>

      {error && <div className="flex gap-2 p-3 bg-red-900/30 border border-red-500/40 rounded text-red-300 text-sm whitespace-pre-wrap"><AlertCircle size={16} className="flex-shrink-0" />{error}</div>}
      {logs.length > 0 && <div className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 space-y-1">{logs.map((log, index) => <div key={index}>{log}</div>)}</div>}
      {result && <pre className="bg-gray-800 border border-gray-700 rounded p-3 text-xs text-gray-300 font-mono max-h-96 overflow-auto whitespace-pre-wrap">{result.slice(0, 3000)}{result.length > 3000 ? '\n...' : ''}</pre>}
    </div>
  );
};
