export const terminalKinds = ['DI', 'DO', 'AI', 'AO'] as const;
export type TerminalKind = typeof terminalKinds[number];

type Sequence = { prefix: string; start: string; suffix: string };
type Anchor = Sequence & { index: number };
type TerminalProfile = { io: Anchor[]; tb: Anchor[] };
export type TerminalMappingConfig = { version: 7; profiles: Record<TerminalKind, TerminalProfile> };
export type TerminalPointCounts = Record<TerminalKind, number>;
export type TerminalNumberLookup = (kind: TerminalKind, label: string) => string;
export const terminalMappingStorageKey = 'signalTerminalBlockTemplates';

const letters: Record<TerminalKind, string> = { DI: 'X', DO: 'Y', AI: 'A', AO: 'B' };
const digitalContacts = ['+', '-'] as const;
const analogContacts = ['24V', '+', '-', '0V'] as const;
type TerminalContact = typeof analogContacts[number];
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
  const { io, tb } = config.profiles[kind];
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

export function createTerminalNumberLookup(config: TerminalMappingConfig, pointCounts: TerminalPointCounts): TerminalNumberLookup {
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
  return (kind, label) => rowsByKind.get(kind)?.get(terminalLabelKey(label)) ?? '';
}

export function updateTerminalMapping(config: TerminalMappingConfig, kind: TerminalKind, column: 'io' | 'tb', index: number, value: string, contact: TerminalContact): TerminalMappingConfig | null {
  const profile = config.profiles[kind];
  const analog = isAnalog(kind);
  const current = formatSequence(profile[column], index);
  const input = value.trim();
  if (input === current + (column === 'io' ? (analog ? ' ' : '') + contact : '')) return config;
  const base = column !== 'io' ? input : input.replace(analog ? /(?:\s+(?:24V|0V)|\s*[+\-−])$/i : /[+\-−]$/, '');
  if (base === current) return config;
  const match = (column === 'io' && analog ? /^(.*?)([0-9]+)$/ : /^(.*?)([0-9]+)([^0-9]*)$/).exec(base);
  if (!match || !match[1] || (column === 'tb' && !/^TB.+-$/i.test(match[1]))) return null;
  const anchors = profile[column].filter(anchor => anchor.index < index);
  anchors.push({ index, prefix: match[1], start: match[2], suffix: match[3] ?? '' });
  return { ...config, profiles: { ...config.profiles, [kind]: { ...profile, [column]: anchors } } };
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
      config.profiles[kind] = { io: readAnchors(profile.io), tb };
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
    if (kind !== 'DI') continue;
    if (typeof source.tagPrefix === 'string') profile.io[0].prefix = source.tagPrefix;
    if (isIndex(source.tagStart)) profile.io[0].start = String(source.tagStart).padStart(2, '0');
    const ioSuffix = (suffix: unknown) => typeof suffix === 'string' ? suffix.replace(/[+\-−]$/, '') : '';
    profile.io[0].suffix = ioSuffix(source.tagSuffix);
    if (Array.isArray(source.tagAnchors)) {
      const anchors = new Map([[0, profile.io[0]]]);
      for (const anchor of source.tagAnchors) {
        if (isRecord(anchor) && isIndex(anchor.index) && isIndex(anchor.number) && typeof anchor.prefix === 'string') {
          anchors.set(anchor.index, { index: anchor.index, prefix: anchor.prefix, start: String(anchor.number).padStart(2, '0'), suffix: ioSuffix(anchor.suffix) });
        }
      }
      profile.io = [...anchors.values()].sort((a, b) => a.index - b.index);
    }
  }
  return config;
}
