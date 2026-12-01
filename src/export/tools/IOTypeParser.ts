export type IOType = 'DI' | 'DO' | 'AI' | 'AO';

export interface IOTypeValidationResult {
  valid: boolean;
  ioType?: IOType;
  typeFromColumn?: IOType;
  typeFromAddress?: IOType;
  error?: string;
}

const IO_TYPES: readonly IOType[] = ['DI', 'DO', 'AI', 'AO'];

export function parseIOTypeColumn(value: unknown): IOType | null {
  const normalized = String(value ?? '').trim().toUpperCase();
  return IO_TYPES.includes(normalized as IOType) ? normalized as IOType : null;
}

export function parseIOTypeFromAddress(value: unknown): IOType | null {
  const address = String(value ?? '').trim().toUpperCase();
  if (!address) return null;

  // Siemens addresses
  if (/^I\d+\.\d+$/.test(address)) return 'DI';
  if (/^Q\d+\.\d+$/.test(address)) return 'DO';
  if (/^PIW\d+$/.test(address)) return 'AI';
  if (/^PQW\d+$/.test(address)) return 'AO';

  // AB addresses: slot and point/channel numbers are variable.
  if (/^RO:\d+:I\.DATA\.\d+$/.test(address)) return 'DI';
  if (/^RO:\d+:O\.DATA\.\d+$/.test(address)) return 'DO';
  if (/^RO:\d+:I\.CH\d+DATA$/.test(address)) return 'AI';
  if (/^RO:\d+:O\.CH\d+DATA$/.test(address)) return 'AO';

  return null;
}

export function validateIOTypeAndAddress(
  typeValue: unknown,
  addressValue: unknown,
): IOTypeValidationResult {
  const rawType = String(typeValue ?? '').trim();
  const rawAddress = String(addressValue ?? '').trim();
  const typeFromColumn = parseIOTypeColumn(typeValue);
  const typeFromAddress = parseIOTypeFromAddress(addressValue);

  if (!rawType) {
    return { valid: false, typeFromAddress: typeFromAddress ?? undefined, error: 'L列 IO Type 为空' };
  }
  if (!typeFromColumn) {
    return { valid: false, typeFromAddress: typeFromAddress ?? undefined, error: `L列 IO Type "${rawType}" 无效，应为 DI、DO、AI 或 AO` };
  }
  if (!rawAddress) {
    return { valid: false, typeFromColumn, error: 'J列 IO Address 为空' };
  }
  if (!typeFromAddress) {
    return { valid: false, typeFromColumn, error: `J列 IO Address "${rawAddress}" 格式无法识别` };
  }
  if (typeFromColumn !== typeFromAddress) {
    return {
      valid: false,
      typeFromColumn,
      typeFromAddress,
      error: `L列类型为 ${typeFromColumn}，但J列地址 "${rawAddress}" 对应 ${typeFromAddress}`,
    };
  }

  return { valid: true, ioType: typeFromColumn, typeFromColumn, typeFromAddress };
}
