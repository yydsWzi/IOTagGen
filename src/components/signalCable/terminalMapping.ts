import { parseTerminalPosition } from '../../export/tools/TerminalPosition';

export const terminalKinds = ['DI', 'DO', 'AI', 'AO'] as const;
export type TerminalKind = typeof terminalKinds[number];

type Sequence = { prefix: string; start: string; suffix: string };
type Anchor = Sequence & { index: number };
type TerminalProfile = { io: Anchor[]; tb: Anchor[] };
export type TerminalMappingConfig = { version: 7; profiles: Record<TerminalKind, TerminalProfile> };
export type TerminalPointCounts = Record<TerminalKind, number>;
export type TerminalNumberLookup = (kind: TerminalKind, label: string, cabinet?: string) => string;
export const terminalMappingStorageKey = 'signalTerminalBlockTemplates';

const letters: Record<TerminalKind, string> = { DI: 'X', DO: 'Y', AI: 'A', AO: 'B' };
const digitalContacts = ['+', '-'] as const;
const analogContacts = ['24V', '+', '-', '0V'] as const;
const isAnalog = (kind: TerminalKind) => kind === 'AI' || kind === 'AO';

function defaultProfile(kind: TerminalKind): TerminalProfile {
  return {
    io: [{ index: 0, prefix: `T1S1${letters[kind]}`, start: isAnalog(kind) ? '0' : '00', suffix: '' }],
    tb: [{ index: 0, prefix: 'TB1-', start: '1', suffix: '' }],
  };
}

export function createTerminalMapping(): TerminalMappingConfig {
  return { version: 7, profiles: { DI: defaultProfile('DI'), DO: defaultProfile('DO'), AI: defaultProfile('AI'), AO: defaultProfile('AO') } };
}

function formatSequence(anchors: Anchor[], index: number): string {
  let anchor = anchors[0];
  for (const candidate of anchors) {
    if (candidate.index > index) break;
    anchor = candidate;
  }
  return `${anchor.prefix}${(BigInt(anchor.start) + BigInt(index - anchor.index)).toString().padStart(anchor.start.length, '0')}${anchor.suffix}`;
}

export function terminalRows(config: TerminalMappingConfig, kind: TerminalKind, points: number) {
  const { tb } = config.profiles[kind];
  const { io } = defaultProfile(kind);
  const analog = isAnalog(kind);
  const contacts = analog ? analogContacts : digitalContacts;
  return Array.from({ length: points }, (_, point) => {
    const base = formatSequence(io, point);
    return contacts.map((contact, position) => ({
      point, contact, io: base + (analog ? ' ' : '') + contact,
      tb: formatSequence(tb, point * contacts.length + position),
    }));
  }).flat();
}

const terminalLabelKey = (label: string) => label.normalize('NFKC').trim().toUpperCase()
  .replace(/−/g, '-').replace(/\s+(?=(?:24V|0V|[+-])$)/, '');

export function createTerminalNumberLookup(config: TerminalMappingConfig, pointCounts: TerminalPointCounts,
  offsets?: ReadonlyMap<string, ReadonlyMap<number, number>>): TerminalNumberLookup {
  const rowsByKind = new Map(terminalKinds.map(kind => {
    const numbers = new Map<string, string>();
    for (const row of terminalRows(config, kind, pointCounts[kind])) {
      const key = terminalLabelKey(row.io);
      const previous = numbers.get(key);
      // An ambiguous label cannot identify a physical terminal.
      numbers.set(key, previous === undefined || previous === row.tb ? row.tb : '');
    }
    return [kind, numbers];
  }));
  return (kind, label, cabinet) => {
    const position = parseTerminalPosition(terminalLabelKey(label));
    if (!position) return '';
    const { station, slot, point } = position;
    const tb = rowsByKind.get(kind)?.get('T1S1' + point);
    if (!tb) return '';
    const previousSlots = station === 1 ? 0 : offsets?.get(cabinet)?.get(station);
    if (previousSlots === undefined) return '';
    const offset = previousSlots + slot - 1;
    if (offset === 0) return tb;
    // 只递增端子排编号，保留单模块内的端子序号、补零与后缀。
    const match = /^(TB)(\d+)(-.*)$/i.exec(tb);
    if (!match || !Number.isSafeInteger(offset)) return '';
    return match[1] + (BigInt(match[2]) + BigInt(offset)).toString().padStart(match[2].length, '0') + match[3];
  };
}

export function updateTerminalNumber(config: TerminalMappingConfig, kind: TerminalKind, index: number, value: string): TerminalMappingConfig | null {
  const profile = config.profiles[kind];
  const current = formatSequence(profile.tb, index);
  let input = value.trim();
  if (/^TB\d+$/i.test(input)) input += /-\d+[^0-9]*$/.exec(current)?.[0] ?? '-1';
  if (input === current) return config;
  const match = /^(TB.+-)([0-9]+)([^0-9]*)$/i.exec(input);
  if (!match) return null;
  const anchors = profile.tb.filter(anchor => anchor.index < index);
  anchors.push({ index, prefix: match[1], start: match[2], suffix: match[3] ?? '' });
  return { ...config, profiles: { ...config.profiles, [kind]: { ...profile, tb: anchors } } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function readAnchors(value: unknown): Anchor[] {
  if (!Array.isArray(value)) throw new Error('端子对照配置缺少编号序列。');
  const anchors = value.map(item => {
    if (!isRecord(item) || !isIndex(item.index) || typeof item.prefix !== 'string'
      || typeof item.start !== 'string' || !/^[0-9]+$/.test(item.start) || typeof item.suffix !== 'string') {
      throw new Error('端子对照配置中有无效的编号序列。');
    }
    return { index: item.index, prefix: item.prefix, start: item.start, suffix: item.suffix };
  });
  if (anchors[0]?.index !== 0 || anchors.some((item, i) => i > 0 && item.index <= anchors[i - 1].index)) {
    throw new Error('端子对照配置中的编号序列顺序无效。');
  }
  return anchors;
}

export function readTerminalMapping(raw: string): TerminalMappingConfig {
  const loaded: unknown = JSON.parse(raw);
  const config = createTerminalMapping();
  if (!isRecord(loaded)) throw new Error('文件不是受支持的端子对照配置。');
  if ((loaded.version === 6 || loaded.version === 7) && isRecord(loaded.profiles)) {
    for (const kind of terminalKinds) {
      const profile = loaded.profiles[kind];
      if (!isRecord(profile)) throw new Error(`端子对照配置缺少 ${kind}。`);
      const tb = readAnchors(profile.tb);
      if (loaded.version === 6 && isAnalog(kind)) {
        // Keep the starting number and move later overrides to their original signal contacts.
        for (const anchor of tb.slice(1)) {
          anchor.index = Math.floor(anchor.index / digitalContacts.length) * analogContacts.length + 1 + anchor.index % digitalContacts.length;
        }
      }
      // 保留 v7 导出结构以便旧版读取，但不允许历史自定义标签改写固定 IO 序列。
      config.profiles[kind].tb = tb;
    }
    return config;
  }
  if (loaded.version === 1 && Array.isArray(loaded.strips)) return config;
  if (![2, 3, 4, 5].includes(Number(loaded.version)) || !Array.isArray(loaded.profiles)) {
    throw new Error('文件不是受支持的端子对照配置。');
  }
  const legacyProfiles = loaded.profiles.filter(isRecord);
  for (const kind of terminalKinds) {
    const source = legacyProfiles.find(profile => profile.kind === kind || (profile.kind === 'AI/AO' && (kind === 'AI' || kind === 'AO')));
    if (!source) throw new Error(`旧版端子模板缺少 ${kind}。`);
    const profile = config.profiles[kind];
    if (isIndex(source.numberStart)) profile.tb[0].start = String(source.numberStart);
    if (typeof source.numberSuffix === 'string') profile.tb[0].suffix = source.numberSuffix;
  }
  return config;
}
