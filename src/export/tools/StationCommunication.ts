import { AB_CONTROLNET_MODULES, AB_ETHERNET_MODULES, SIEMENS_MODULE_TYPES, isCommunicationModule, type PLCConfig, type SlotConfig, type StationProtocol } from '../../types';
import { IO_WORKBOOK_TEMPLATE } from '../template/WorkbookTemplateContract';
import { getImIpAssignments } from './ImIpAddress';

const rowTitles = IO_WORKBOOK_TEMPLATE.configCommunicationRows;
export const STATION_PROTOCOLS = {
  profinet: { plcType: 'siemens', name: 'PROFINET', field: 'IP 地址', row: rowTitles.ip, range: null },
  profibus: { plcType: 'siemens', name: 'PROFIBUS', field: 'PROFIBUS 站号', row: rowTitles.profibus, range: [0, 125] },
  'ethernet-ip': { plcType: 'ab', name: 'EtherNet/IP', field: 'IP 地址', row: rowTitles.ip, range: null },
  controlnet: { plcType: 'ab', name: 'ControlNet', field: 'ControlNet 站号', row: rowTitles.controlnet, range: [1, 99] },
} as const;

export function getStationProtocol(config: PLCConfig): StationProtocol {
  if (config.stationProtocol && STATION_PROTOCOLS[config.stationProtocol]?.plcType === config.plcType) return config.stationProtocol;
  if (config.plcType === 'siemens') return 'profinet';
  return inferAbStationProtocol(config.cabinets.filter((cabinet) => !cabinet.isCPUOnly)
    .flatMap((cabinet) => cabinet.stations.flatMap((station) => station.slots)));
}

export function inferAbStationProtocol(slots: { moduleType: string }[]): 'ethernet-ip' | 'controlnet' {
  const types = new Set(slots.map(({ moduleType }) => moduleType.toUpperCase()));
  return AB_CONTROLNET_MODULES.some((type) => types.has(type)) && !AB_ETHERNET_MODULES.some((type) => types.has(type))
    ? 'controlnet' : 'ethernet-ip';
}

export function formatConfigPlcTitle(config: PLCConfig): string {
  const vendor = config.plcType === 'siemens' ? 'Siemens' : 'AB';
  return config.plcModel + '（' + vendor + '+' + config.slaveType + '+' + STATION_PROTOCOLS[getStationProtocol(config)].name + '）';
}

export function parseStationProtocol(value: string, plcType: PLCConfig['plcType']): StationProtocol | undefined {
  const normalized = value.toUpperCase().replace(/[\s/-]/g, '');
  return (Object.keys(STATION_PROTOCOLS) as StationProtocol[]).find((protocol) => {
    const item = STATION_PROTOCOLS[protocol];
    return item.plcType === plcType && item.name.toUpperCase().replace('/', '') === normalized;
  });
}

export function protocolFromConfigRow(value: string, plcType: PLCConfig['plcType']): StationProtocol | undefined {
  const label = value.toLowerCase().replace(/\s+/g, '');
  if (label === rowTitles.ip.toLowerCase().replace(/\s+/g, '') || label === 'ip地址') {
    return plcType === 'siemens' ? 'profinet' : 'ethernet-ip';
  }
  if (plcType === 'siemens' && /^profibus(?:station(?:number|no\.?)|address|站号|地址)$/.test(label)) return 'profibus';
  if (plcType === 'ab' && /^controlnet(?:(?:node|station)(?:number|no\.?)|address|站号|地址)$/.test(label)) return 'controlnet';
  return undefined;
}

export function getDefaultStationAdapter(config: Pick<PLCConfig, 'plcType' | 'slaveType'>, protocol: StationProtocol): string {
  if (config.plcType === 'siemens') return 'IM';
  if (config.slaveType === '1794') return protocol === 'controlnet' ? '1794-ACNR15' : '1794-AENTR';
  return protocol === 'controlnet' ? '1756-CN2R' : '1756-EN2TR';
}

export function getStationModuleTypes(config: PLCConfig, protocol = getStationProtocol(config)): readonly string[] {
  if (config.plcType === 'siemens') return SIEMENS_MODULE_TYPES;
  const family = config.slaveType === '1794' ? '1794-' : '1756-';
  const adapters = protocol === 'controlnet' ? AB_CONTROLNET_MODULES : AB_ETHERNET_MODULES;
  return [...adapters.filter((type) => type.startsWith(family)), ...SIEMENS_MODULE_TYPES.filter((type) => type !== 'IM')];
}

export function parseManualStationAddress(protocol: StationProtocol, raw: string): string | number | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  const { range, field } = STATION_PROTOCOLS[protocol];
  if (range) {
    const number = /^\d+$/.test(value) ? Number(value) : NaN;
    if (number < range[0] || number > range[1] || !Number.isInteger(number)) {
      throw new Error(field + '必须是 ' + range[0] + '–' + range[1] + ' 的整数。');
    }
    return number;
  }
  const parts = value.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)
    || Number(parts[0]) === 0 || Number(parts[0]) === 127 || Number(parts[0]) >= 224) {
    throw new Error('请输入有效的 IPv4 地址。');
  }
  return parts.map(Number).join('.');
}

export function getStationCommunication(config: PLCConfig) {
  const protocol = getStationProtocol(config);
  const spec = STATION_PROTOCOLS[protocol];
  if (protocol === 'profinet') return { protocol, spec, ...getImIpAssignments(config) };
  const addresses = new Map<string, string>();
  const issues = new Map<string, string>();
  const used = new Map<string, { id: string; label: string }>();
  for (const cabinet of config.cabinets) {
    if (cabinet.isCPUOnly) continue;
    for (const station of cabinet.stations) {
      for (const slot of station.slots.filter((item) => isCommunicationModule(item.moduleType))) {
        const label = cabinet.name + ' / ' + station.name + ' / 槽位 ' + slot.slotNumber;
        const raw = String(spec.range ? slot.stationNumber ?? '' : slot.imIpAddress ?? '');
        if (!raw) continue;
        addresses.set(slot.id, raw);
        try {
          const value = parseManualStationAddress(protocol, raw);
          if (value === undefined) continue;
          const key = String(value);
          addresses.set(slot.id, key);
          const first = used.get(key);
          if (first) {
            issues.set(slot.id, label + ' 的' + spec.field + ' ' + key + ' 与 ' + first.label + ' 重复。');
            issues.set(first.id, first.label + ' 的' + spec.field + ' ' + key + ' 与 ' + label + ' 重复。');
          } else {
            used.set(key, { id: slot.id, label });
          }
        } catch (error) {
          issues.set(slot.id, label + ' ' + (error instanceof Error ? error.message : String(error)));
        }
      }
    }
  }
  return { protocol, spec, addresses, issues, startSlotId: undefined };
}

export function getCommunicationCellValue(slot: SlotConfig, communication: ReturnType<typeof getStationCommunication>): string | number {
  const value = communication.addresses.get(slot.id);
  return value === undefined ? '' : communication.spec.range && /^\d+$/.test(value) ? Number(value) : value;
}

export function getValidatedStationCommunication(config: PLCConfig): ReturnType<typeof getStationCommunication> {
  const communication = getStationCommunication(config);
  const { issues } = communication;
  if (issues.size) {
    throw new Error('PLC ' + (config.plcModel || config.projectName) + ' 的从站通讯地址无效：' + [...issues.values()].slice(0, 20).join('；'));
  }
  return communication;
}
