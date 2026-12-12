import { useCallback, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const COMMON_RADICES = [2, 8, 10, 16, 32] as const;
const REGISTER_WIDTHS = [8, 16, 32, 64, 128, 256] as const;

type ByteOrder = 'high-first' | 'low-first';
type BitOrder = 'high-first' | 'low-first';

interface RadixValue {
  radix: number;
  value: string;
}

function parseRadixInteger(raw: string, radix: number): bigint | null {
  const normalized = raw.trim().toUpperCase();
  if (!normalized || normalized === '-' || radix < 2 || radix > 36) return null;

  const negative = normalized.startsWith('-');
  const digits = negative ? normalized.slice(1) : normalized;
  if (!digits) return null;

  let result = 0n;
  const bigRadix = BigInt(radix);
  for (const char of digits) {
    const digit = DIGITS.indexOf(char);
    if (digit < 0 || digit >= radix) return null;
    result = result * bigRadix + BigInt(digit);
  }
  return negative ? -result : result;
}

function formatRadixInteger(value: bigint, radix: number): string {
  return value.toString(radix).toUpperCase();
}

function buildValues(value: bigint): RadixValue[] {
  return COMMON_RADICES.map((radix) => ({ radix, value: formatRadixInteger(value, radix) }));
}

function transformBinaryDisplay(
  raw: string,
  width: number,
  byteOrder: ByteOrder,
  bitOrder: BitOrder,
  toDisplay: boolean,
): string {
  const trimmed = raw.trim();
  const negative = trimmed.startsWith('-');
  const bits = negative ? trimmed.slice(1) : trimmed;
  if (!/^[01]+$/.test(bits)) return raw;

  const displayWidth = Math.max(width, Math.ceil(bits.length / 8) * 8);
  const padded = bits.padStart(displayWidth, '0');
  const bytes = padded.match(/.{8}/g) ?? [];
  const reverseByteOrder = byteOrder === 'low-first';
  const reverseBitOrder = bitOrder === 'low-first';
  const displayBytes = [...bytes];

  if (reverseByteOrder) displayBytes.reverse();
  if (reverseBitOrder) {
    for (let index = 0; index < displayBytes.length; index++) {
      displayBytes[index] = displayBytes[index].split('').reverse().join('');
    }
  }

  const result = displayBytes.join(toDisplay ? ' ' : '');
  return negative ? `-${result}` : result;
}

export const RadixConverter: React.FC = () => {
  const [values, setValues] = useState<RadixValue[]>(() => buildValues(255n));
  const [sourceRadix, setSourceRadix] = useState<number>(10);
  const [showMore, setShowMore] = useState(false);
  const [customRadixText, setCustomRadixText] = useState('3');
  const [customValue, setCustomValue] = useState(formatRadixInteger(255n, 3));
  const [registerWidth, setRegisterWidth] = useState<number>(16);
  const [byteOrder, setByteOrder] = useState<ByteOrder>('high-first');
  const [bitOrder, setBitOrder] = useState<BitOrder>('high-first');
  const [error, setError] = useState('');

  const customRadix = useMemo(() => {
    const value = Number(customRadixText);
    return Number.isInteger(value) && value >= 2 && value <= 36 ? value : null;
  }, [customRadixText]);

  const updateFromValue = useCallback((radix: number, raw: string, custom = false) => {
    setSourceRadix(radix);
    if (custom) {
      setCustomValue(raw.toUpperCase());
    } else {
      setValues((current) => current.map((item) => (
        item.radix === radix ? { ...item, value: raw.toUpperCase() } : item
      )));
    }

    const parsed = parseRadixInteger(raw, radix);
    if (parsed === null) {
      setError(raw.trim() ? `${radix} 进制输入包含无效字符` : '');
      return;
    }

    setError('');
    setValues(buildValues(parsed));
    if (customRadix) setCustomValue(formatRadixInteger(parsed, customRadix));
  }, [customRadix]);

  const handleCustomRadixChange = (raw: string) => {
    setCustomRadixText(raw);
    const radix = Number(raw);
    if (!Number.isInteger(radix) || radix < 2 || radix > 36) {
      setError('自定义进制必须是 2 到 36 的整数');
      setCustomValue('');
      return;
    }

    const decimalValue = values.find((item) => item.radix === 10)?.value ?? '';
    const parsed = parseRadixInteger(decimalValue, 10);
    setError('');
    setCustomValue(parsed === null ? '' : formatRadixInteger(parsed, radix));
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {values.map((item) => {
          const isSource = sourceRadix === item.radix;
          return (
            <div key={item.radix}>
              <label className="block text-gray-300 text-sm mb-1">{item.radix} 进制</label>
              <input
                type="text"
                value={item.radix === 2
                  ? transformBinaryDisplay(item.value, registerWidth, byteOrder, bitOrder, true)
                  : item.value}
                onChange={(event) => {
                  const raw = item.radix === 2
                    ? transformBinaryDisplay(event.target.value.replace(/[\s_]/g, ''), registerWidth, byteOrder, bitOrder, false)
                    : event.target.value;
                  updateFromValue(item.radix, raw);
                }}
                onFocus={() => setSourceRadix(item.radix)}
                spellCheck={false}
                className={`w-full px-3 py-2 rounded-lg border text-sm font-mono uppercase ${
                  isSource
                    ? 'bg-gray-700 text-white border-gray-600 focus:border-orange-500 focus:outline-none'
                    : 'bg-gray-700/50 text-orange-400 border-gray-600'
                }`}
              />
              {item.radix === 2 && (
                <div className="mt-2 grid grid-cols-1 gap-2">
                  <label className="flex items-center justify-between gap-2 text-xs text-gray-400">
                    寄存器位宽
                    <select
                      value={registerWidth}
                      onChange={(event) => setRegisterWidth(Number(event.target.value))}
                      className="rounded border border-gray-600 bg-gray-800 px-2 py-1 text-gray-200"
                    >
                      {REGISTER_WIDTHS.map((width) => <option key={width} value={width}>{width} 位</option>)}
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs text-gray-400">
                    字节顺序
                    <select
                      value={byteOrder}
                      onChange={(event) => setByteOrder(event.target.value as ByteOrder)}
                      className="rounded border border-gray-600 bg-gray-800 px-2 py-1 text-gray-200"
                    >
                      <option value="high-first">高字节在左</option>
                      <option value="low-first">低字节在左</option>
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs text-gray-400">
                    字节内位序
                    <select
                      value={bitOrder}
                      onChange={(event) => setBitOrder(event.target.value as BitOrder)}
                      className="rounded border border-gray-600 bg-gray-800 px-2 py-1 text-gray-200"
                    >
                      <option value="high-first">高位在左（bit 7 → bit 0）</option>
                      <option value="low-first">低位在左（bit 0 → bit 7）</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setShowMore((visible) => !visible)}
        aria-expanded={showMore}
        className="flex items-center gap-2 text-sm text-gray-300 hover:text-white transition-colors"
      >
        {showMore ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        更多
      </button>

      {showMore && (
        <div className="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] gap-3 p-3 bg-gray-700/30 rounded-lg">
          <div>
            <label className="block text-gray-300 text-sm mb-1">自定义进制</label>
            <input
              type="number"
              min="2"
              max="36"
              step="1"
              value={customRadixText}
              onChange={(event) => handleCustomRadixChange(event.target.value)}
              className="w-full px-3 py-2 rounded-lg border bg-gray-700 text-white border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
            />
          </div>
          <div>
            <label className="block text-gray-300 text-sm mb-1">
              {customRadix ? `${customRadix} 进制数值` : '数值'}
            </label>
            <input
              type="text"
              value={customValue}
              disabled={!customRadix}
              onChange={(event) => {
                if (customRadix) updateFromValue(customRadix, event.target.value, true);
              }}
              onFocus={() => { if (customRadix) setSourceRadix(customRadix); }}
              spellCheck={false}
              className={`w-full px-3 py-2 rounded-lg border text-sm font-mono uppercase disabled:opacity-50 ${
                customRadix && sourceRadix === customRadix
                  ? 'bg-gray-700 text-white border-gray-600 focus:border-orange-500 focus:outline-none'
                  : 'bg-gray-700/50 text-orange-400 border-gray-600'
              }`}
            />
          </div>
        </div>
      )}

      {error && <p className="text-red-400 text-xs">{error}</p>}
      <p className="text-gray-500 text-xs">仅支持整数；可使用 0-9、A-Z 表示数位，字母不区分大小写。二进制字段按所选位宽补零并分字节显示，字节顺序与字节内位序只改变显示和输入解释，不改变其他进制的数值含义。</p>
    </div>
  );
};
