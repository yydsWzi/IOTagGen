export const REGISTER_VALUE_TYPES = ['Int32', 'UInt32', 'Float32', 'Int64', 'UInt64', 'Float64'] as const;
export type RegisterValueType = typeof REGISTER_VALUE_TYPES[number];
export type RegisterInputFormat = 'hexWords' | 'decimalWords' | 'hexBytes';
export type RegisterValue = bigint | number;

export interface RegisterOrder {
  /** Source byte indices in decoded order, most significant byte first. */
  indices: readonly number[];
  reverseBits: boolean;
}

export type RegisterReference =
  | { kind: 'value'; value: RegisterValue; tolerance: number }
  | { kind: 'range'; min: RegisterValue; max: RegisterValue };

export function registerCount(type: RegisterValueType): 2 | 4 {
  return type.endsWith('32') ? 2 : 4;
}

export function parseRegisterBytes(input: string, format: RegisterInputFormat, words: number): number[] {
  const tokens = input.trim().split(/[\s,，;；]+/).filter(Boolean);
  if (format === 'hexBytes') {
    const bytes = tokens.length === 1
      ? tokens[0].replace(/^0x/i, '').match(/.{1,2}/g) ?? []
      : tokens.map(token => token.replace(/^0x/i, ''));
    if (bytes.length !== words * 2 || bytes.some(byte => !/^[0-9a-f]{2}$/i.test(byte))) {
      throw new Error('请输入恰好 ' + words * 2 + ' 个两位十六进制字节。');
    }
    return bytes.map(byte => parseInt(byte, 16));
  }
  if (tokens.length !== words) throw new Error('请输入恰好 ' + words + ' 个寄存器值。');
  return tokens.flatMap((token, index) => {
    const hex = format === 'hexWords';
    const valid = hex ? /^(?:0x)?[0-9a-f]{1,4}$/i.test(token) : /^[+-]?\d+$/.test(token);
    const value = hex ? parseInt(token, 16) : Number(token);
    if (!valid || value < -32768 || value > 65535) throw new Error('第 ' + (index + 1) + ' 个寄存器超出 16 位范围或格式有误。');
    return [(value >>> 8) & 255, value & 255];
  });
}

function parseDecimal(input: string): number {
  const raw = input.trim();
  const value = Number(raw);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(value)) {
    throw new Error('请输入有限的十进制数。');
  }
  return value;
}

export function parseRegisterValue(input: string, type: RegisterValueType): RegisterValue {
  if (type.startsWith('Float')) return parseDecimal(input);
  const raw = input.trim();
  if (!/^[+-]?\d+$/.test(raw)) throw new Error('请输入十进制整数。');
  const value = BigInt(raw);
  const width = registerCount(type) * 16;
  const normalized = type.startsWith('U') ? BigInt.asUintN(width, value) : BigInt.asIntN(width, value);
  if (normalized !== value) throw new Error('数值超出 ' + type + ' 的范围。');
  return value;
}

export function parseRegisterTolerance(input: string): number {
  const value = parseDecimal(input);
  if (value < 0) throw new Error('允许误差必须大于或等于零。');
  return value;
}

function asView(bytes: readonly number[]): DataView {
  return new DataView(Uint8Array.from(bytes).buffer);
}

export function decodeRegisterValues(bytes: readonly number[]): Partial<Record<RegisterValueType, RegisterValue>> {
  const view = asView(bytes);
  if (bytes.length === 4) {
    return { Int32: BigInt(view.getInt32(0)), UInt32: BigInt(view.getUint32(0)), Float32: view.getFloat32(0) };
  }
  return { Int64: view.getBigInt64(0), UInt64: view.getBigUint64(0), Float64: view.getFloat64(0) };
}

export function encodeRegisterValue(value: RegisterValue, type: RegisterValueType): number[] {
  const bytes = new Uint8Array(registerCount(type) * 2);
  const view = new DataView(bytes.buffer);
  switch (type) {
    case 'Int32': view.setInt32(0, Number(value)); break;
    case 'UInt32': view.setUint32(0, Number(value)); break;
    case 'Int64': view.setBigInt64(0, BigInt(value)); break;
    case 'UInt64': view.setBigUint64(0, BigInt(value)); break;
    case 'Float32':
      if (!Number.isFinite(Math.fround(Number(value)))) throw new Error('期望值超出 Float32 的有限数值范围。');
      view.setFloat32(0, Number(value));
      break;
    case 'Float64': view.setFloat64(0, Number(value)); break;
  }
  return [...bytes];
}

function reverseByte(value: number): number {
  let reversed = 0;
  for (let bit = 0; bit < 8; bit++) reversed |= ((value >>> bit) & 1) << (7 - bit);
  return reversed;
}

export function decodeRegisterBytes(source: readonly number[], order: RegisterOrder): number[] {
  return order.indices.map(index => order.reverseBits ? reverseByte(source[index]) : source[index]);
}

export function encodeRegisterBytes(decoded: readonly number[], order: RegisterOrder): number[] {
  const source = new Array<number>(decoded.length);
  order.indices.forEach((sourceIndex, decodedIndex) => {
    const byte = decoded[decodedIndex];
    source[sourceIndex] = order.reverseBits ? reverseByte(byte) : byte;
  });
  return source;
}

function permutations(words: readonly number[]): number[][] {
  if (!words.length) return [[]];
  return words.flatMap(word => permutations(words.filter(other => other !== word)).map(rest => [word, ...rest]));
}

export function registerOrders(words: 2 | 4, allWords: boolean, includeBitReverse: boolean): RegisterOrder[] {
  const orders = words === 2 ? [[0, 1], [1, 0]] : [[0, 1, 2, 3], [3, 2, 1, 0], [2, 3, 0, 1], [1, 0, 3, 2]];
  if (words === 4 && allWords) {
    orders.push(...permutations([0, 1, 2, 3]).filter(candidate =>
      !orders.some(common => common.join() === candidate.join())));
  }
  const standard = orders.flatMap(order => [false, true].map(swapped => ({
    indices: order.flatMap(word => swapped ? [word * 2 + 1, word * 2] : [word * 2, word * 2 + 1]),
    reverseBits: false,
  })));
  return includeBitReverse ? [...standard, ...standard.map(order => ({ ...order, reverseBits: true }))] : standard;
}

export function registerOrderLabel(order: RegisterOrder): string {
  return order.indices.map(index => 'ABCDEFGH'[index]).join('') + (order.reverseBits ? ' + 位反转' : '');
}

export function describeRegisterOrder(order: RegisterOrder): string {
  const pairs = order.indices.filter((_, position) => position % 2 === 0);
  const intact = pairs.every((index, i) => (index ^ 1) === order.indices[i * 2 + 1]);
  const description = intact
    ? '寄存器 ' + pairs.map(index => (index >> 1) + 1).join(' → ') + '，' + (
      pairs.every(index => index % 2 === 0) ? '字内原序' :
      pairs.every(index => index % 2 === 1) ? '字内高低字节互换' :
      '交换源寄存器 ' + pairs.filter(index => index % 2 === 1).map(index => (index >> 1) + 1).join('、') + ' 的高低字节')
    : '源字节 ' + order.indices.map(index => 'ABCDEFGH'[index]).join(' → ');
  return description + (order.reverseBits ? '，每字节实际反转 8 位' : '');
}

export function compareRegisterValue(value: RegisterValue, reference: RegisterReference) {
  const target = reference.kind === 'value' ? reference.value :
    value < reference.min ? reference.min : value > reference.max ? reference.max : value;
  const delta = typeof value === 'bigint' ? value - BigInt(target) : value - Number(target);
  const finite = typeof value === 'bigint' || Number.isFinite(value);
  const distance = finite ? (delta < 0 ? -delta : delta) : Infinity;
  const tolerance = reference.kind === 'value' ? reference.tolerance : 0;
  return { delta, distance, matches: finite && distance <= tolerance };
}

export function byteHex(value: number): string {
  return value.toString(16).padStart(2, '0').toUpperCase();
}

export function registerHex(bytes: readonly number[]): string {
  return bytes.filter((_, index) => index % 2 === 0)
    .map((byte, index) => byteHex(byte) + byteHex(bytes[index * 2 + 1])).join(' ');
}

export function formatRegisterValue(value: RegisterValue): string {
  return Object.is(value, -0) ? '-0' : String(value);
}
