import type { PLCConfig, SlotConfig } from '../../types';

export const IM_SUBNET_MASK = 'FFFFFF00';
export const FIRST_IM_HOST = 3;
const DEFAULT_IM_IP = 0xc0a80a00 + FIRST_IM_HOST;

export function parseImIp(value: string): number | undefined {
  if (typeof value !== 'string') return undefined;
  const parts = value.trim().split('.');
  if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255)) return undefined;
  const [first, , , host] = parts.map(Number);
  if (first === 0 || first === 127 || first >= 224 || host === 0 || host === 255) return undefined;
  return parts.reduce((ip, part) => ip * 256 + Number(part), 0);
}

export function formatImIp(ip: number): string {
  return [24, 16, 8, 0].map((shift) => (ip >>> shift) & 255).join('.');
}

export function getImIpSubnet(ip: number): number {
  return ip - ip % 256;
}

export function isImIpUnlocked(slot: { imIpUnlocked?: boolean; imIpAddress?: string }): boolean {
  return slot.imIpUnlocked ?? Boolean(slot.imIpAddress);
}

function getImEntries(config: PLCConfig) {
  return config.cabinets.filter((cabinet) => !cabinet.isCPUOnly)
    .flatMap((cabinet) => cabinet.stations.flatMap((station) => station.slots.filter((slot) => slot.moduleType === 'IM')
      .map((slot, index) => ({ slot, label: cabinet.name + ' / ' + station.name + ' / IM ' + (index + 1) }))));
}

export function getFirstImAddress(config: PLCConfig): string | undefined {
  const entries = getImEntries(config);
  const first = (items: typeof entries) => items.map(({ slot }) => slot.imIpAddress).find((value) => parseImIp(value ?? '') !== undefined);
  return first(entries.filter(({ slot }) => slot.slotNumber === 0)) ?? first(entries);
}

function getImStart(config: PLCConfig, firstSlot: SlotConfig | undefined): number {
  const ip = parseImIp(config.imIpStart ?? firstSlot?.imIpReserved ?? (firstSlot?.imIpUnlocked === undefined ? firstSlot?.imIpAddress : undefined) ?? '');
  return ip === undefined ? DEFAULT_IM_IP : Math.max(ip, getImIpSubnet(ip) + FIRST_IM_HOST);
}

export function getImIpAssignments(config: PLCConfig) {
  const addresses = new Map<string, string>();
  const automatic = new Map<string, string>();
  const issues = new Map<string, string>();
  if (config.plcType !== 'siemens') return { addresses, automatic, issues, startSlotId: undefined };

  const entries = getImEntries(config);
  const firstSlot = entries[0]?.slot;
  const start = getImStart(config, firstSlot);
  const network = getImIpSubnet(start);
  const used = new Map<number, typeof entries[number]>();
  for (const entry of entries) {
    if (!isImIpUnlocked(entry.slot)) continue;
    const text = entry.slot.imIpAddress;
    if (!text) continue;
    const ip = parseImIp(text);
    addresses.set(entry.slot.id, text);
    if (ip === undefined) {
      issues.set(entry.slot.id, entry.label + '：IPv4 无效，请填写可用的 /24 主机地址。');
    } else if (ip % 256 < FIRST_IM_HOST) {
      issues.set(entry.slot.id, entry.label + '：.1 和 .2 为 CPU PN-IO 保留。');
    } else {
      const other = used.get(ip);
      if (other) issues.set(entry.slot.id, entry.label + '：IP ' + text + ' 与 ' + other.label + ' 重复。');
      else used.set(ip, entry);
    }
  }

  for (const [index, entry] of entries.entries()) {
    const { slot, label } = entry;
    const candidate = start + index;
    const candidateText = formatImIp(candidate);
    const available = candidate < network + 255;
    if (available) automatic.set(slot.id, candidateText);
    if (isImIpUnlocked(slot)) {
      const ip = parseImIp(slot.imIpAddress ?? '');
      if (ip !== undefined && getImIpSubnet(ip) !== network && !issues.has(slot.id)) {
        issues.set(slot.id, label + '：IP 必须位于 ' + formatImIp(network) + '/24。');
      }
      continue;
    }
    if (!available) {
      issues.set(slot.id, label + '：当前 /24 子网无可自动分配的 IP，请调整起始 IP 或子网。');
      continue;
    }
    addresses.set(slot.id, candidateText);
    const other = used.get(candidate);
    if (other) issues.set(other.slot.id, other.label + '：IP ' + candidateText + ' 与 ' + label + ' 的自动地址重复。');
    else used.set(candidate, entry);
  }
  return { addresses, automatic, issues, startSlotId: firstSlot?.id };
}

type LegacyImConfig = PLCConfig & { independentImSubnets?: boolean; imIpStartA?: string; imIpStartB?: string };

export function hasLegacyImSettings(config: PLCConfig): boolean {
  return 'independentImSubnets' in config || 'imIpStartA' in config || 'imIpStartB' in config;
}

export function migrateImSubnet(config: LegacyImConfig): PLCConfig {
  const { independentImSubnets, imIpStartA, imIpStartB, ...current } = config;
  const oldStart = parseImIp(imIpStartA ?? '');
  if (!current.imIpStart && oldStart !== undefined) current.imIpStart = formatImIp(oldStart);
  if (current.plcType !== 'siemens' || current.slaveType !== 'ET200SP-HA') return current;

  const entries = getImEntries(current);
  if (!entries.length) return current;
  const start = getImStart(current, entries[0].slot);
  const subnet = getImIpSubnet(start);
  const assigned = getImIpAssignments(current);
  const used = new Set<number>();
  const manual = new Set<number>();
  for (const { slot } of entries) {
    const address = parseImIp(assigned.addresses.get(slot.id) ?? '');
    if (address === undefined || getImIpSubnet(address) !== subnet) continue;
    used.add(address);
    if (isImIpUnlocked(slot)) manual.add(address);
  }
  const replacements = new Map<string, string | undefined>();
  const reserveAddress = (slotId: string, preferred?: number) => {
    const preferredAvailable = preferred !== undefined && preferred % 256 >= FIRST_IM_HOST && !used.has(preferred);
    let next = preferredAvailable ? preferred : subnet + FIRST_IM_HOST;
    while (next < subnet + 255 && used.has(next)) next++;
    if (next < subnet + 255) used.add(next);
    replacements.set(slotId, next < subnet + 255 ? formatImIp(next) : undefined);
  };
  for (const { slot } of entries) {
    const address = parseImIp(slot.imIpAddress ?? '');
    if (!isImIpUnlocked(slot) || address === undefined || getImIpSubnet(address) === subnet) continue;
    // Keep existing addresses in the shared subnet and prefer the old host number if it is free.
    reserveAddress(slot.id, subnet + address % 256);
  }
  if (!replacements.size && !independentImSubnets && !imIpStartB) return current;

  for (const { slot } of entries) {
    if (isImIpUnlocked(slot)) continue;
    const address = parseImIp(assigned.automatic.get(slot.id) ?? '');
    if (address === undefined || !manual.has(address)) continue;
    reserveAddress(slot.id);
  }

  return {
    ...current,
    imIpStart: formatImIp(start),
    cabinets: current.cabinets.map((cabinet) => ({
      ...cabinet,
      stations: cabinet.stations.map((station) => ({
        ...station,
        slots: station.slots.map((slot) => {
          if (replacements.has(slot.id)) return { ...slot, imIpAddress: replacements.get(slot.id), imIpUnlocked: true, imIpReserved: undefined };
          const reserved = parseImIp(slot.imIpReserved ?? '');
          return reserved !== undefined && getImIpSubnet(reserved) !== subnet ? { ...slot, imIpReserved: undefined } : slot;
        }),
      })),
    })),
  };
}
