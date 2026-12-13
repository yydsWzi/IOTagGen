// 已登记的编号以 CS-GMS-PLC.asc 为准，扩展号段见 STEP7 块编号占用清单。
const EQ_DATA_DB = 131;

export const STEP7_BLOCKS = {
  detFiveFive: 110,
  det: { normal: [60, 99], oxygen: [54, 59] },
  udt: {
    EMO: [121, 129], UVIR: [161, 169], PT: [171, 179], VG: [181, 189],
    LAU: [201, 209], GE: [221, 250], EQ: [EQ_DATA_DB, EQ_DATA_DB], FAN: [211, 211],
    MJ: [212, 212], PA: [213, 213],
  },
  emo: { db: 121, outer: 121, inner: 120, legacyInner: 111 },
  pt: { first: 171, last: 179, inner: 170, legacyOuter: 160, legacyInner: 161 },
  vg: { first: 181, last: 189, inner: 180, legacyOuter: 170, legacyInner: 171, previousOuter: 180, previousInner: 181 },
  lau: { db: 201, outer: 201, inner: 200, legacyInner: 201 },
  geSpareDb: 221,
  ge: { first: 221, last: 250, inner: 210, legacyInner: 211, fan: 211, access: 212, broadcast: 213 },
} as const;

const DB_MOVES: Record<string, Readonly<Record<number, number>>> = {
  EMO: { 12: STEP7_BLOCKS.emo.db },
  LAU: { 14: STEP7_BLOCKS.lau.db },
  PT: { 30: 171 },
  VG: { 17: 181 },
  EQ: { 11: EQ_DATA_DB, 130: EQ_DATA_DB },
  UVIR: { 13: 161 },
  GE: { 100: 221, 101: 222 },
  FAN: { 120: 211 },
  MJ: { 121: 212 },
  PA: { 122: 213 },
};

const DB_DEVICE_ALIASES: Record<string, string> = {
  HT: 'PT', TT: 'PT', PSG: 'VG', SEI: 'EQ', EEF: 'FAN', ACS: 'MJ', GB: 'PA', PAS: 'PA',
};

export function mappedStep7DbNumber(device: string, number: number): number {
  const type = device.toUpperCase();
  return DB_MOVES[DB_DEVICE_ALIASES[type] ?? type]?.[number] ?? number;
}

type DbRange = readonly [number, number];
export function step7UdtDbRanges(device: string): readonly DbRange[] {
  const type = device.toUpperCase();
  const canonical = DB_DEVICE_ALIASES[type] ?? type;
  if (!Object.prototype.hasOwnProperty.call(STEP7_BLOCKS.udt, canonical)) return [];
  const primary = STEP7_BLOCKS.udt[canonical as keyof typeof STEP7_BLOCKS.udt];
  return ['FAN', 'MJ', 'PA'].includes(canonical) ? [primary, [214, 219]] : [primary];
}

export function detStep7DbNumber(kind: string, number: number): number {
  return kind === 'oxygen' && number === 89 ? 59 : number;
}

function formatDbRange([first, last]: DbRange): string {
  return first === last ? `DB${first}` : `DB${first}–${last}`;
}

export function describeStep7DbExtension(startDb: number, count: number): string {
  const lastDb = startDb + count - 1;
  if (!Number.isSafeInteger(startDb) || startDb < 1 || !Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(lastDb)) {
    return '请填写有效的起始 DB 和新增数量';
  }
  return formatDbRange([startDb, lastDb]);
}

export function assertStep7DbRange(device: string, number: number, ranges: readonly DbRange[], source: string) {
  if (!ranges.length) throw new Error(`${source}：${device} 的 DB${number} 无法校验，映射表未分配该类型的 DB 号段。`);
  if (!ranges.some((range) => inStep7Range(number, range))) {
    throw new Error(`${source}：${device} 使用 DB${number}，允许号段为 ${ranges.map(formatDbRange).join('、')}。`);
  }
}

export function inStep7Range(number: number, [first, last]: readonly [number, number]): boolean {
  return Number.isInteger(number) && number >= first && number <= last;
}

export function planStep7DbExtension(device: string, occupied: readonly number[], count: number, ranges: readonly DbRange[], startDb?: number): number {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('新增 DB 块数必须是正整数');
  if (!ranges.length) throw new Error(`${device} 在映射表中没有分配 DB 号段，无法扩展。`);
  const used = new Set(occupied);
  const allowed = new Set(ranges.flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, i) => first + i)));
  const allowedRangeText = ranges.map(formatDbRange).join('、');
  if (startDb !== undefined) {
    if (!Number.isSafeInteger(startDb) || startDb < 1) throw new Error('安全起始 DB 编号必须是正整数');
    let consecutive = 0;
    while (allowed.has(startDb + consecutive) && !used.has(startDb + consecutive)) consecutive++;
    if (count > consecutive) {
      const nextDb = startDb + consecutive;
      const reason = allowed.has(nextDb) ? `DB${nextDb} 已在源码中占用` : `DB${nextDb} 超出允许号段`;
      throw new Error(`${device} 从 DB${startDb} 申请扩展 ${count} 个 DB，允许号段为 ${allowedRangeText}。从指定起点连续可用 ${consecutive} 个，${reason}。`);
    }
    return startDb;
  }
  const available = [...allowed].filter((db) => !used.has(db)).sort((a, b) => a - b);
  const nextDb = Math.max(0, ...occupied) + 1;
  let longest = 0;
  let consecutive = 0;
  let fallback: number | undefined;
  for (let i = 0; i < available.length; i++) {
    consecutive = available[i] === available[i - 1] + 1 ? consecutive + 1 : 1;
    longest = Math.max(longest, consecutive);
    if (consecutive >= count) {
      const start = available[i] - count + 1;
      if (start >= nextDb) return start;
      fallback ??= start;
    }
  }
  if (fallback !== undefined) return fallback;
  throw new Error(`${device} 申请扩展 ${count} 个 DB，允许号段为 ${allowedRangeText}。按当前源码剩余 ${available.length} 个，最多连续可用 ${longest} 个，连续编号差 ${count - longest} 个。`);
}

export function renumberStep7DataBlocks<Block extends { dbNumber: number; start: number }>(
  source: string,
  blocks: readonly Block[],
  targetNumber: (block: Block) => number,
): string {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const targets = new Set<number>();
  for (const block of blocks) {
    const number = targetNumber(block);
    if (targets.has(number)) throw new Error(`DB${number} 在编号转换后重复，请核对源码中的 DB 块`);
    targets.add(number);
    if (number !== block.dbNumber) {
      lines[block.start] = lines[block.start].replace(/(DATA_BLOCK\s+DB\s+)\d+/i, (_match, prefix) => prefix + number);
    }
  }
  return lines.join(newline);
}

export function renumberStep7Call(source: string, current: number, legacy: number) {
  return source.replace(/^([ \t]*CALL[ \t]+FC[ \t]+)(\d+)(?=\s*\()/im, (match, prefix, number) =>
    Number(number) === legacy || Number(number) === current ? prefix + current : match);
}

export function renumberStep7Function(source: string, number: number) {
  return source.replace(/^(\s*FUNCTION\s+FC\s+)\d+\b/im, (_match, prefix) => prefix + number);
}
