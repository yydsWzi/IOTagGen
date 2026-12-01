import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx-js-style';
import {
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ServerCog,
  Trash2,
  Upload,
} from 'lucide-react';

type DriverType = 'SIDIR' | 'OMRONFINS';
type ServerType = 'OI' | 'DA';

type SidirRow = {
  deviceName: string;
  networkAddress: string;
  rack: string;
  slot: string;
  connectionResource: string;
  groupName: string;
  updateInterval: string;
};

type OmronRow = {
  deviceName: string;
  ipAddress: string;
  portNumber: string;
  unitId: string;
  mode: string;
  groupName: string;
  updateInterval: string;
};

type DriverRow = SidirRow | OmronRow;

type ParsedSource = {
  driverType: DriverType;
  serverType: ServerType;
  rows: DriverRow[];
  document: XMLDocument;
  channelMode: string;
};

const SIDIR_HEADERS = [
  'DeviceNode NAME',
  'NetworkAddress',
  'TSAPRack',
  'TSAPSlot',
  'ConnectionResource',
  'DeviceGroup NAME',
  'UPDATEINTERVAL',
] as const;

const OMRON_HEADERS = [
  'DeviceNode NAME',
  'IP address',
  'port number',
  'Unit ID',
  'Mode',
  'DeviceGroup NAME',
  'UPDATEINTERVAL',
] as const;

const DRIVER_PATHS = {
  OI: String.raw`C:\ProgramData\Wonderware\OI-Server\$Operations Integration Supervisory Servers$`,
  DA: String.raw`C:\ProgramData\Wonderware\DAServer`,
};

function directChildren(parent: Element, tagName: string): Element[] {
  return Array.from(parent.children).filter((child) => child.tagName === tagName);
}

function childText(parent: Element, tagName: string): string {
  return directChildren(parent, tagName)[0]?.textContent?.trim() ?? '';
}

function parseXml(text: string): XMLDocument {
  const document = new DOMParser().parseFromString(text, 'application/xml');
  const error = document.querySelector('parsererror');
  if (error) throw new Error(`AAcfg XML 格式错误：${error.textContent?.trim() || '无法解析'}`);
  if (document.documentElement.tagName !== 'DASConfiguration') {
    throw new Error('AAcfg 根节点必须为 DASConfiguration');
  }
  return document;
}

function findChannel(document: XMLDocument): Element {
  const channels = directChildren(document.documentElement, 'DeviceNode');
  if (channels.length !== 1) {
    throw new Error(`当前工具要求源码包含一个驱动通道，实际找到 ${channels.length} 个`);
  }
  return channels[0];
}

function detectDriver(channel: Element): DriverType {
  const type = (channel.getAttribute('TYPE') ?? '').toUpperCase();
  if (type === 'PORTCPS7') return 'SIDIR';
  if (type === 'CHANNELSELECTOR') return 'OMRONFINS';
  throw new Error(`不支持的驱动通道类型：${channel.getAttribute('TYPE') || '空'}`);
}

function detectServer(document: XMLDocument, channel: Element, driverType: DriverType): ServerType {
  const system = directChildren(document.documentElement, 'System')[0];
  if (system && childText(system, '__Driver__').toUpperCase().includes('OI.')) return 'OI';
  const devices = directChildren(channel, 'DeviceNode');
  if (driverType === 'SIDIR') {
    const deviceType = devices[0]?.getAttribute('TYPE')?.toUpperCase();
    if (deviceType === 'LEGACY') return 'OI';
    if (deviceType === 'S7CP') return 'DA';
  } else {
    const station = devices.map((device) => childText(device, 'Station')).find(Boolean);
    if (station && station.split(':').length >= 6) return 'OI';
    if (station) return 'DA';
  }
  throw new Error('无法从源码设备节点识别 OI Server 或 DA Server');
}

function readSingleGroup(device: Element): Element {
  const groups = directChildren(device, 'DeviceGroup');
  const name = device.getAttribute('NAME') || '未命名设备';
  if (groups.length !== 1) {
    throw new Error(`设备 ${name} 必须且只能包含一个 DeviceGroup，实际为 ${groups.length} 个`);
  }
  return groups[0];
}

function parseSource(text: string): ParsedSource {
  const document = parseXml(text);
  const channel = findChannel(document);
  const driverType = detectDriver(channel);
  const serverType = detectServer(document, channel, driverType);
  const devices = directChildren(channel, 'DeviceNode');
  if (devices.length === 0) throw new Error('源码中没有可处理的 DeviceNode');
  const channelMode = childText(channel, 'String2') || 'CS1';

  const rows: DriverRow[] = devices.map((device) => {
    const group = readSingleGroup(device);
    const base = {
      deviceName: (device.getAttribute('NAME') ?? '').trim(),
      groupName: (group.getAttribute('NAME') ?? '').trim(),
      updateInterval: (group.getAttribute('UPDATEINTERVAL') ?? '').trim() || '1000',
    };
    if (driverType === 'SIDIR') {
      return {
        ...base,
        networkAddress: childText(device, 'NetworkAddress'),
        rack: childText(device, 'TSAPRack'),
        slot: childText(device, 'TSAPSlot'),
        connectionResource: childText(device, 'ConnectionResource') || '3',
      } satisfies SidirRow;
    }
    const station = childText(device, 'Station').split(':').map((part) => part.trim());
    return {
      ...base,
      ipAddress: station[0] ?? '',
      portNumber: station[1] ?? '',
      unitId: station[4] ?? '0',
      mode: station[5] || channelMode,
    } satisfies OmronRow;
  });
  validateRows(rows, driverType);
  return { driverType, serverType, rows, document, channelMode };
}

function isIpv4(value: string): boolean {
  const parts = value.split('.');
  return parts.length === 4 && parts.every((part) => /^\d+$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
}

function requireInteger(value: string, label: string, row: number, min = 0, max = Number.MAX_SAFE_INTEGER): void {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`Excel 第 ${row} 行 ${label} 必须为 ${min}-${max} 的整数`);
  }
}

function validateRows(rows: DriverRow[], driverType: DriverType): void {
  if (rows.length === 0) throw new Error('Excel 中没有有效设备行');
  const names = new Set<string>();
  rows.forEach((row, index) => {
    const excelRow = index + 3;
    if (!row.deviceName || !row.groupName) {
      throw new Error(`Excel 第 ${excelRow} 行 DeviceNode NAME 和 DeviceGroup NAME 均不能为空`);
    }
    const normalizedName = row.deviceName.toUpperCase();
    if (names.has(normalizedName)) throw new Error(`Excel 中 DeviceNode NAME 重复：${row.deviceName}`);
    names.add(normalizedName);
    requireInteger(row.updateInterval, 'UPDATEINTERVAL', excelRow, 1, 2147483647);
    if (driverType === 'SIDIR') {
      const item = row as SidirRow;
      if (!isIpv4(item.networkAddress)) throw new Error(`Excel 第 ${excelRow} 行 NetworkAddress 不是有效 IPv4 地址`);
      requireInteger(item.rack, 'TSAPRack', excelRow, 0, 255);
      requireInteger(item.slot, 'TSAPSlot', excelRow, 0, 255);
      requireInteger(item.connectionResource, 'ConnectionResource', excelRow, 1, 255);
    } else {
      const item = row as OmronRow;
      if (!isIpv4(item.ipAddress)) throw new Error(`Excel 第 ${excelRow} 行 IP address 不是有效 IPv4 地址`);
      requireInteger(item.portNumber, 'port number', excelRow, 1, 65535);
      if (item.unitId) requireInteger(item.unitId, 'Unit ID', excelRow, 0, 255);
      if (item.mode && !/^[A-Za-z0-9_-]+$/.test(item.mode)) {
        throw new Error(`Excel 第 ${excelRow} 行 Mode 格式无效`);
      }
    }
  });
}

function cellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function readWorkbook(buffer: ArrayBuffer, driverType: DriverType): DriverRow[] {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames.find((name) => name !== '说明');
  if (!sheetName) throw new Error('Excel 中没有参数工作表');
  const grid = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheetName], { header: 1, defval: '' });
  const expected = driverType === 'SIDIR' ? SIDIR_HEADERS : OMRON_HEADERS;
  const headerIndex = grid.findIndex((row) => expected.every((header, index) => cellValue(row[index]) === header));
  if (headerIndex < 0) throw new Error(`Excel 表头与 ${driverType} 模板不一致，请重新下载对应模板`);
  const dataRows = grid.slice(headerIndex + 1).filter((row) => {
    const first = cellValue(row[0]);
    return first && first !== '填写说明（导入时自动忽略）';
  });
  const rows: DriverRow[] = dataRows.map((row) => driverType === 'SIDIR'
    ? {
        deviceName: cellValue(row[0]),
        networkAddress: cellValue(row[1]),
        rack: cellValue(row[2]),
        slot: cellValue(row[3]),
        connectionResource: cellValue(row[4]) || '3',
        groupName: cellValue(row[5]),
        updateInterval: cellValue(row[6]) || '1000',
      } satisfies SidirRow
    : {
        deviceName: cellValue(row[0]),
        ipAddress: cellValue(row[1]),
        portNumber: cellValue(row[2]),
        unitId: cellValue(row[3]),
        mode: cellValue(row[4]),
        groupName: cellValue(row[5]),
        updateInterval: cellValue(row[6]) || '1000',
      } satisfies OmronRow);
  validateRows(rows, driverType);
  return rows;
}

const thinBorder = {
  top: { style: 'thin', color: { rgb: 'B7C9E2' } },
  bottom: { style: 'thin', color: { rgb: 'B7C9E2' } },
  left: { style: 'thin', color: { rgb: 'B7C9E2' } },
  right: { style: 'thin', color: { rgb: 'B7C9E2' } },
};

function createWorkbook(driverType: DriverType, rows: DriverRow[]): XLSX.WorkBook {
  const headers = driverType === 'SIDIR' ? [...SIDIR_HEADERS] : [...OMRON_HEADERS];
  const explanation = driverType === 'SIDIR'
    ? ['填写说明（导入时自动忽略）', 'IPv4 地址', '远程机架号，整数', '远程插槽号，整数', '连接资源，可为空，默认 3', '每个设备的组名', '毫秒，正整数']
    : ['填写说明（导入时自动忽略）', 'IPv4 地址', '1-65535', '可空，默认 0', '可空；源码取 String2，直接生成默认 CS1', '每个设备唯一组名', '毫秒，正整数'];
  const values = rows.map((row) => driverType === 'SIDIR'
    ? [
        row.deviceName,
        (row as SidirRow).networkAddress,
        (row as SidirRow).rack,
        (row as SidirRow).slot,
        (row as SidirRow).connectionResource,
        row.groupName,
        row.updateInterval,
      ]
    : [
        row.deviceName,
        (row as OmronRow).ipAddress,
        (row as OmronRow).portNumber,
        (row as OmronRow).unitId,
        (row as OmronRow).mode,
        row.groupName,
        row.updateInterval,
      ]);
  const worksheet = XLSX.utils.aoa_to_sheet([headers, explanation, ...values]);
  worksheet['!cols'] = headers.map((header) => ({ wch: header.includes('NAME') || header.includes('Address') ? 28 : 20 }));
  worksheet['!freeze'] = { xSplit: 0, ySplit: 2 };
  const range = XLSX.utils.decode_range(worksheet['!ref'] ?? 'A1:G2');
  for (let row = range.s.r; row <= range.e.r; row += 1) {
    for (let column = range.s.c; column <= range.e.c; column += 1) {
      const address = XLSX.utils.encode_cell({ r: row, c: column });
      if (!worksheet[address]) continue;
      worksheet[address].s = {
        font: { name: 'Microsoft YaHei', sz: row === 0 ? 10 : 9, bold: row === 0, color: { rgb: row === 0 ? 'FFFFFF' : '1F2937' } },
        fill: { patternType: 'solid', fgColor: { rgb: row === 0 ? 'D97706' : row === 1 ? 'FFF2CC' : 'FFFFFF' } },
        alignment: { vertical: 'center', horizontal: row === 0 ? 'center' : 'left', wrapText: true },
        border: thinBorder,
      };
    }
  }
  worksheet['!rows'] = [{ hpt: 24 }, { hpt: 34 }];

  const instructions = XLSX.utils.aoa_to_sheet([
    [`${driverType} 驱动参数模板`],
    ['用途', '每行对应一个 DeviceNode；每个 DeviceNode 只允许一个 DeviceGroup。'],
    ...(driverType === 'SIDIR' ? [['SIDIR 参数', 'TSAPRack 为远程机架号；TSAPSlot 为远程插槽号；ConnectionResource 为连接资源，可留空，空值按 3 生成。']] : []),
    ['同步规则', 'Excel 中有的设备会新增或更新；源码有而 Excel 没有的设备，必须在页面确认后才会删除。'],
    ['DA 转 OI', '先粘贴 DA 源码并下载含提取参数的 Excel；补全 OI 缺失字段后重新导入并生成。'],
    ['OMRONFINS', 'Unit ID 为空使用 0；Mode 为空时优先取源码通道 String2，无源码时使用 CS1。'],
    ['输出', '页面仅提供复制结果，请自行粘贴回目标配置文件。'],
  ]);
  instructions['!cols'] = [{ wch: 18 }, { wch: 100 }];
  const instructionRange = XLSX.utils.decode_range(instructions['!ref'] ?? 'A1:B6');
  for (let row = instructionRange.s.r; row <= instructionRange.e.r; row += 1) {
    for (let column = instructionRange.s.c; column <= instructionRange.e.c; column += 1) {
      const address = XLSX.utils.encode_cell({ r: row, c: column });
      if (!instructions[address]) continue;
      instructions[address].s = {
        font: { name: 'Microsoft YaHei', sz: row === 0 ? 12 : 9, bold: row === 0 || column === 0, color: { rgb: row === 0 ? 'FFFFFF' : '1F2937' } },
        fill: { patternType: 'solid', fgColor: { rgb: row === 0 ? 'D97706' : column === 0 ? 'FFF2CC' : 'FFFFFF' } },
        alignment: { vertical: 'center', horizontal: row === 0 ? 'center' : 'left', wrapText: true },
        border: thinBorder,
      };
    }
  }
  instructions['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
  instructions['!rows'] = [{ hpt: 28 }, ...Array.from({ length: driverType === 'SIDIR' ? 6 : 5 }, () => ({ hpt: 34 }))];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, `${driverType}参数`);
  XLSX.utils.book_append_sheet(workbook, instructions, '说明');
  return workbook;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function sidirDevice(row: SidirRow, serverType: ServerType): string {
  const deviceType = serverType === 'OI' ? 'Legacy' : 'S7Cp';
  const messageEnabled = serverType === 'OI' ? '<MessageEnabled>-1</MessageEnabled>' : '';
  return `<DeviceNode NAME="${escapeXml(row.deviceName)}" TYPE="${deviceType}" DELIMITER="."><_ImageId>2</_ImageId><NetworkAddress>${escapeXml(row.networkAddress)}</NetworkAddress><TSAPRack>${row.rack}</TSAPRack><TSAPSlot>${row.slot}</TSAPSlot><ConnectionResource>${row.connectionResource}</ConnectionResource><MessageTimeout>15000</MessageTimeout><ConnectionTimeout>30000</ConnectionTimeout><AlarmsAndEvents>0</AlarmsAndEvents><AlarmsTimeDiff>0</AlarmsTimeDiff><LTSAPFront>1</LTSAPFront><LTSAPBack>0</LTSAPBack><Port>102</Port><UsePLCAlarmTime>0</UsePLCAlarmTime><PingEnabled>0</PingEnabled><PingInterval>60</PingInterval>${messageEnabled}<DeviceGroup NAME="${escapeXml(row.groupName)}" TYPE="S7TOPIC" UPDATEINTERVAL="${row.updateInterval}"><BlockServices_InitValTimeout>5000</BlockServices_InitValTimeout><BlockServices_UpdateTimeout>5000</BlockServices_UpdateTimeout><CyclicServices_Limit>1</CyclicServices_Limit><CyclicServices_Mode>0</CyclicServices_Mode><MessageEnabled>1</MessageEnabled><OptimizationMode>2</OptimizationMode><PokeMode>1</PokeMode><ReadContiguousIO>0</ReadContiguousIO></DeviceGroup></DeviceNode>`;
}

function omronDevice(row: OmronRow, serverType: ServerType, fallbackMode: string): string {
  const nodeNumber = row.ipAddress.split('.').at(-1)!;
  const station = serverType === 'OI'
    ? `${row.ipAddress}:${row.portNumber}:0:${nodeNumber}:${row.unitId || '0'}:${row.mode || fallbackMode || 'CS1'}`
    : `${row.ipAddress}:${row.portNumber}:0:${nodeNumber}`;
  const authFields = serverType === 'OI' ? '<Username></Username><AuthString1></AuthString1><AuthInteger1>0</AuthInteger1><AuthInteger2>0</AuthInteger2>' : '';
  return `<DeviceNode NAME="${escapeXml(row.deviceName)}" TYPE="DeviceSelector" DELIMITER="."><_ImageId>1</_ImageId><MessageEnabled>-1</MessageEnabled><Station>${escapeXml(station)}</Station>${authFields}<DeviceGroup NAME="${escapeXml(row.groupName)}" TYPE="" UPDATEINTERVAL="${row.updateInterval}"/></DeviceNode>`;
}

function defaultSystem(driverType: DriverType, serverType: ServerType): string {
  const driver = driverType === 'OMRONFINS' && serverType === 'OI' ? '<__Driver__>OI.OMRONFINS</__Driver__>' : '';
  return `<System NAME="SYSTEM" TYPE="SYSTEM"><_ImageId>0</_ImageId><CaseSensitive>0</CaseSensitive><DefaultDelimiter>.</DefaultDelimiter><DefaultPokeMode>2</DefaultPokeMode><EnableSystemItems>1</EnableSystemItems><LinkTopicCache>0</LinkTopicCache><LockConfigurationFile>0</LockConfigurationFile><ProtocolTimerTick>50</ProtocolTimerTick><SimulationMode>0</SimulationMode><SlowPollInterval>${driverType === 'SIDIR' ? '60000' : '1000'}</SlowPollInterval><SubscriptionTransactionRatio>2</SubscriptionTransactionRatio><TransactionsBacklog>0</TransactionsBacklog><TransactionTimeout>60000</TransactionTimeout><UniqueDeviceGroup>1</UniqueDeviceGroup><UpdateInterval>1000</UpdateInterval><MaximumQueuedTransactions>75</MaximumQueuedTransactions><MaximumQueuedUpdates>1</MaximumQueuedUpdates><DDESLTimerTick>50</DDESLTimerTick><MessageEnabled>1</MessageEnabled>${driver}</System>`;
}

function defaultChannelStart(driverType: DriverType, serverType: ServerType, mode: string): string {
  if (driverType === 'SIDIR') {
    const name = serverType === 'OI' ? 'PORT' : 'PortCpS7';
    return `<DeviceNode NAME="${name}" TYPE="PortCpS7" DELIMITER="."><_ImageId>1</_ImageId><ProductVersion>2.0.000</ProductVersion><MessageEnabled>1</MessageEnabled>`;
  }
  const channelName = serverType === 'OI' ? 'GC' : 'GC_GR_VMB';
  const baudRate = serverType === 'OI' ? '9600' : '110';
  const string1 = serverType === 'OI' ? 'UDP' : 'TCP/IP';
  return `<DeviceNode NAME="${channelName}" TYPE="ChannelSelector" DELIMITER="."><_ImageId>1</_ImageId><MessageEnabled>1</MessageEnabled><COMPort>COM2</COMPort><ConnectionType>0</ConnectionType><StopBits>1</StopBits><BaudRate>${baudRate}</BaudRate><Parity>0</Parity><DataBits>8</DataBits><Integer1>0</Integer1><Integer2>0</Integer2><String1>${string1}</String1><String2>${escapeXml(mode || 'CS1')}</String2><Retries>3</Retries><RxBufferSize>512</RxBufferSize><TxBufferSize>512</TxBufferSize><TimeoutStartMessage>1000</TimeoutStartMessage><Station></Station><TimeoutEndMessage>0</TimeoutEndMessage><TimeoutBetweenChar>500</TimeoutBetweenChar><TimeoutWaitCTS>100</TimeoutWaitCTS><DisableDTR>0</DisableDTR><EnableIR>0</EnableIR><ControlRTS>0</ControlRTS><VerifyCTS>0</VerifyCTS><MaximumSimultaneousRequests>1</MaximumSimultaneousRequests><MaximumSimultaneousRequestsPerStation>1</MaximumSimultaneousRequestsPerStation><LoadDefaults>0</LoadDefaults>`;
}

function deviceXml(row: DriverRow, driverType: DriverType, serverType: ServerType, fallbackMode: string): string {
  return driverType === 'SIDIR'
    ? sidirDevice(row as SidirRow, serverType)
    : omronDevice(row as OmronRow, serverType, fallbackMode);
}

function serializeDocument(document: XMLDocument): string {
  const compact = new XMLSerializer().serializeToString(document).replace(/\s*<parsererror[\s\S]*$/i, '');
  return compact.replace(/></g, '>\n<');
}

function buildOutput(
  rows: DriverRow[],
  driverType: DriverType,
  serverType: ServerType,
  fallbackMode: string,
  source?: ParsedSource,
): string {
  const deviceContent = rows.map((row) => deviceXml(row, driverType, serverType, fallbackMode)).join('');
  if (source && source.serverType === serverType && source.driverType === driverType) {
    const document = source.document.cloneNode(true) as XMLDocument;
    const channel = findChannel(document);
    directChildren(channel, 'DeviceNode').forEach((device) => channel.removeChild(device));
    const fragmentDocument = parseXml(`<DASConfiguration>${defaultChannelStart(driverType, serverType, fallbackMode)}${deviceContent}</DeviceNode></DASConfiguration>`);
    const generatedChannel = findChannel(fragmentDocument);
    directChildren(generatedChannel, 'DeviceNode').forEach((device) => channel.appendChild(document.importNode(device, true)));
    return serializeDocument(document);
  }
  return serializeDocument(parseXml(`<DASConfiguration>${defaultSystem(driverType, serverType)}${defaultChannelStart(driverType, serverType, fallbackMode)}${deviceContent}</DeviceNode></DASConfiguration>`));
}

export const InTouchDriverTool = () => {
  const [driverType, setDriverType] = useState<DriverType>('SIDIR');
  const [directServerType, setDirectServerType] = useState<ServerType>('OI');
  const [convertToOi, setConvertToOi] = useState(false);
  const [sourceText, setSourceText] = useState('');
  const [excelRows, setExcelRows] = useState<DriverRow[]>([]);
  const [excelName, setExcelName] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copySuccess, setCopySuccess] = useState(false);
  const [pendingDeletes, setPendingDeletes] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const sourceAnalysis = useMemo(() => {
    if (!sourceText.trim()) return { parsed: null as ParsedSource | null, error: '' };
    try {
      return { parsed: parseSource(sourceText.trim()), error: '' };
    } catch (caught) {
      return { parsed: null, error: caught instanceof Error ? caught.message : 'AAcfg 解析失败' };
    }
  }, [sourceText]);

  useEffect(() => {
    if (!sourceAnalysis.parsed) return;
    if (sourceAnalysis.parsed.driverType !== driverType) {
      setExcelRows([]);
      setExcelName('');
      setResult('');
      setPendingDeletes([]);
    }
    setDriverType(sourceAnalysis.parsed.driverType);
    setConvertToOi(false);
    setNotice(`已识别 ${sourceAnalysis.parsed.serverType} Server / ${sourceAnalysis.parsed.driverType}，提取 ${sourceAnalysis.parsed.rows.length} 个设备`);
  }, [driverType, sourceAnalysis.parsed]);

  const targetServerType: ServerType = sourceAnalysis.parsed
    ? sourceAnalysis.parsed.serverType === 'DA' && convertToOi ? 'OI' : sourceAnalysis.parsed.serverType
    : directServerType;

  const resetOutput = useCallback(() => {
    setResult('');
    setPendingDeletes([]);
    setError('');
  }, []);

  const downloadWorkbook = useCallback(() => {
    const extracted = sourceAnalysis.parsed?.driverType === driverType ? sourceAnalysis.parsed.rows : [];
    XLSX.writeFile(createWorkbook(driverType, extracted), `${driverType}_驱动参数${extracted.length ? '_已提取' : '_模板'}.xlsx`);
  }, [driverType, sourceAnalysis.parsed]);

  const handleExcel = useCallback(async (file: File) => {
    try {
      const rows = readWorkbook(await file.arrayBuffer(), driverType);
      setExcelRows(rows);
      setExcelName(file.name);
      setError('');
      setResult('');
      setPendingDeletes([]);
      setNotice(`已导入 ${rows.length} 行 ${driverType} 参数`);
    } catch (caught) {
      setExcelRows([]);
      setExcelName('');
      setError(caught instanceof Error ? caught.message : 'Excel 导入失败');
    }
  }, [driverType]);

  const generate = useCallback((confirmedDeletion = false) => {
    try {
      setError('');
      setResult('');
      validateRows(excelRows, driverType);
      const source = sourceAnalysis.parsed ?? undefined;
      if (sourceText.trim() && !source) throw new Error(sourceAnalysis.error || '请先修正 AAcfg 源码');
      if (source && source.driverType !== driverType) {
        throw new Error(`源码为 ${source.driverType}，与当前选择的 ${driverType} 不一致`);
      }
      const excelNames = new Set(excelRows.map((row) => row.deviceName.toUpperCase()));
      const deletions = source?.rows.filter((row) => !excelNames.has(row.deviceName.toUpperCase())).map((row) => row.deviceName) ?? [];
      if (deletions.length > 0 && !confirmedDeletion) {
        setPendingDeletes(deletions);
        setNotice('Excel 未列出部分源码设备，请确认删除后再生成');
        return;
      }
      const fallbackMode = source?.channelMode || 'CS1';
      setResult(buildOutput(excelRows, driverType, targetServerType, fallbackMode, source));
      setPendingDeletes([]);
      setNotice(`已生成 ${targetServerType} Server ${driverType} 配置，共 ${excelRows.length} 个设备${deletions.length ? `，删除 ${deletions.length} 个旧设备` : ''}`);
    } catch (caught) {
      setPendingDeletes([]);
      setError(caught instanceof Error ? caught.message : '生成失败');
    }
  }, [driverType, excelRows, sourceAnalysis.error, sourceAnalysis.parsed, sourceText, targetServerType]);

  const copyResult = useCallback(async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch {
      setError('复制失败，请手动选择结果文本后复制');
    }
  }, [result]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.75fr)]">
        <section className="space-y-3 rounded-lg border border-gray-700 bg-gray-800/40 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-200">
            <ServerCog size={16} className="text-orange-400" />
            驱动与输出
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-gray-400">
              <span>驱动类型</span>
              <select
                value={driverType}
                onChange={(event) => {
                  setDriverType(event.target.value as DriverType);
                  setExcelRows([]);
                  setExcelName('');
                  resetOutput();
                }}
                className="w-full rounded-md border border-gray-600 bg-gray-700 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
              >
                <option value="SIDIR">SIDIR（西门子）</option>
                <option value="OMRONFINS">OMRONFINS（欧姆龙）</option>
              </select>
            </label>
            {!sourceAnalysis.parsed && (
              <label className="space-y-1 text-xs text-gray-400">
                <span>无源码时生成目标</span>
                <select
                  value={directServerType}
                  onChange={(event) => { setDirectServerType(event.target.value as ServerType); resetOutput(); }}
                  className="w-full rounded-md border border-gray-600 bg-gray-700 px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
                >
                  <option value="OI">OI Server</option>
                  <option value="DA">DA Server</option>
                </select>
              </label>
            )}
          </div>
          {sourceAnalysis.parsed && (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-green-800/60 bg-green-950/30 px-3 py-2 text-xs text-green-300">
              <CheckCircle2 size={15} />
              <span>识别结果：{sourceAnalysis.parsed.serverType} Server / {sourceAnalysis.parsed.driverType} / {sourceAnalysis.parsed.rows.length} 个设备</span>
              {sourceAnalysis.parsed.serverType === 'DA' && (
                <label className="ml-auto flex cursor-pointer items-center gap-2 text-gray-200">
                  <input
                    type="checkbox"
                    checked={convertToOi}
                    onChange={(event) => { setConvertToOi(event.target.checked); resetOutput(); }}
                    className="h-4 w-4 accent-orange-500"
                  />
                  转换为 OI Server
                </label>
              )}
            </div>
          )}
          <div className="space-y-1 text-xs leading-5 text-gray-500">
            <p>OI Server 路径：<span className="font-mono text-gray-400">{DRIVER_PATHS.OI}</span></p>
            <p>DA Server 路径：<span className="font-mono text-gray-400">{DRIVER_PATHS.DA}</span></p>
          </div>
        </section>

        <section className="space-y-3 rounded-lg border border-gray-700 bg-gray-800/40 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-200">
            <FileSpreadsheet size={16} className="text-orange-400" />
            参数 Excel
          </div>
          <p className="text-xs leading-5 text-gray-500">每行一个 DeviceNode，且只包含一个 DeviceGroup。粘贴 DA 源码后，先下载已提取参数并补全 OI 字段。</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={downloadWorkbook} className="flex items-center gap-1.5 rounded-md bg-gray-700 px-3 py-2 text-xs text-gray-200 hover:bg-gray-600">
              <Download size={14} />
              {sourceAnalysis.parsed ? '下载已提取参数' : '下载空白模板'}
            </button>
            <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 rounded-md bg-orange-500 px-3 py-2 text-xs font-medium text-white hover:bg-orange-600">
              <Upload size={14} />
              导入参数 Excel
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleExcel(file);
                event.currentTarget.value = '';
              }}
            />
          </div>
          {excelName && <p className="truncate text-xs text-green-300">{excelName}：{excelRows.length} 行有效设备</p>}
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-medium text-gray-200">现有 AAcfg 内容（可选）</h3>
              <p className="text-xs text-gray-500">请先用记事本打开文件，再将内容完整粘贴到此处；粘贴后自动识别。</p>
            </div>
            <button
              type="button"
              onClick={() => { setSourceText(''); setConvertToOi(false); setNotice(''); resetOutput(); }}
              disabled={!sourceText}
              title="清空源码"
              className="rounded-md p-2 text-gray-500 hover:bg-gray-700 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 size={15} />
            </button>
          </div>
          <textarea
            value={sourceText}
            onChange={(event) => { setSourceText(event.target.value); resetOutput(); }}
            placeholder="粘贴完整 <DASConfiguration> ... </DASConfiguration> 内容；无源码时可留空"
            className="h-[340px] w-full resize-y rounded-lg border border-gray-600 bg-gray-900 p-3 font-mono text-xs leading-5 text-gray-200 focus:border-orange-500 focus:outline-none"
          />
          {sourceAnalysis.error && sourceText.trim() && <p className="text-xs text-red-400">{sourceAnalysis.error}</p>}
        </section>

        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-medium text-gray-200">生成结果</h3>
              <p className="text-xs text-gray-500">输出完整配置内容，仅提供复制；请自行粘贴到目标配置文件。</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => generate(false)}
                disabled={excelRows.length === 0}
                className="flex items-center gap-1.5 rounded-md bg-orange-500 px-3 py-2 text-xs font-medium text-white hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-gray-700 disabled:text-gray-500"
              >
                <RefreshCw size={14} />
                生成配置
              </button>
              <button
                type="button"
                onClick={copyResult}
                disabled={!result}
                className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium ${copySuccess ? 'bg-green-600 text-white' : result ? 'bg-gray-700 text-gray-200 hover:bg-gray-600' : 'cursor-not-allowed bg-gray-700 text-gray-500'}`}
              >
                <Clipboard size={14} />
                {copySuccess ? '已复制' : '复制结果'}
              </button>
            </div>
          </div>
          <textarea
            value={result}
            readOnly
            placeholder="导入参数 Excel 后生成完整驱动配置"
            className="h-[340px] w-full resize-y rounded-lg border border-gray-600 bg-white p-3 font-mono text-xs leading-5 text-black focus:outline-none"
          />
        </section>
      </div>

      {pendingDeletes.length > 0 && (
        <div className="rounded-lg border border-yellow-600/60 bg-yellow-950/30 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-yellow-400" />
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <p className="text-sm font-medium text-yellow-300">确认删除 Excel 未列出的设备</p>
                <p className="mt-1 text-xs text-gray-400">以下 {pendingDeletes.length} 个设备存在于源码但不在 Excel 中。只有确认后，它们才会从生成结果中删除。</p>
              </div>
              <div className="max-h-28 overflow-auto rounded border border-yellow-800/50 bg-gray-950/40 p-2 font-mono text-xs text-gray-300">
                {pendingDeletes.join('\n')}
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => generate(true)} className="rounded-md bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-700">确认删除并生成</button>
                <button type="button" onClick={() => { setPendingDeletes([]); setNotice('已取消生成，源码设备未被删除'); }} className="rounded-md bg-gray-700 px-3 py-2 text-xs text-gray-200 hover:bg-gray-600">取消</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && <div className="rounded-md border border-red-800 bg-red-950/30 px-3 py-2 text-sm text-red-300">{error}</div>}
      {notice && !error && <div className="rounded-md border border-gray-700 bg-gray-800/50 px-3 py-2 text-xs text-gray-300">{notice}</div>}
    </div>
  );
};
