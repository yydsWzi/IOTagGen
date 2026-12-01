import { useCallback, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const COMMON_RADICES = [2, 8, 10, 16, 32] as const;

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

export const RadixConverter: React.FC = () => {
  const [values, setValues] = useState<RadixValue[]>(() => buildValues(255n));
  const [sourceRadix, setSourceRadix] = useState<number>(10);
  const [showMore, setShowMore] = useState(false);
  const [customRadixText, setCustomRadixText] = useState('3');
  const [customValue, setCustomValue] = useState(formatRadixInteger(255n, 3));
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
                value={item.value}
                onChange={(event) => updateFromValue(item.radix, event.target.value)}
                onFocus={() => setSourceRadix(item.radix)}
                spellCheck={false}
                className={`w-full px-3 py-2 rounded-lg border text-sm font-mono uppercase ${
                  isSource
                    ? 'bg-gray-700 text-white border-gray-600 focus:border-orange-500 focus:outline-none'
                    : 'bg-gray-700/50 text-orange-400 border-gray-600'
                }`}
              />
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
      <p className="text-gray-500 text-xs">仅支持整数；可使用 0-9、A-Z 表示数位，字母不区分大小写。</p>
    </div>
  );
};
