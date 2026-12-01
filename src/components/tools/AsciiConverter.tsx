import { useMemo, useState } from 'react';

const FORMATS = [
  { id: 'text', label: '文本', radix: 0 },
  { id: 'decimal', label: '十进制 ASCII', radix: 10 },
  { id: 'hex', label: '十六进制 ASCII', radix: 16 },
  { id: 'binary', label: '二进制 ASCII', radix: 2 },
  { id: 'octal', label: '八进制 ASCII', radix: 8 },
] as const;

// 严格校验完整数位，避免 parseInt 将非法输入截断后误解码。
export function parseAscii(raw: string, radix: number): number[] {
  if (radix === 0) {
    return Array.from(raw, (char, index) => {
      const code = char.codePointAt(0)!;
      if (code > 127) throw new Error(`第 ${index + 1} 个字符“${char}”超出标准 ASCII 范围（0–127），不支持中文或其他 Unicode 字符。`);
      return code;
    });
  }
  if (!raw.trim()) return [];
  const patterns: Record<number, RegExp> = { 10: /^\d+$/, 16: /^[\da-f]+$/i, 2: /^[01]+$/, 8: /^[0-7]+$/ };
  return raw.trim().split(/[\s,，;；]+/).map((token, index) => {
    if (!patterns[radix]?.test(token)) throw new Error(`第 ${index + 1} 项“${token}”不是有效的 ${radix} 进制整数。`);
    const code = parseInt(token, radix);
    if (code > 127) throw new Error(`第 ${index + 1} 项“${token}”超出 ASCII 范围（十进制 0–127）。`);
    return code;
  });
}

export const AsciiConverter: React.FC = () => {
  const [source, setSource] = useState<{ id: string; radix: number; raw: string }>({ id: 'text', radix: 0, raw: 'Hello PLC!' });
  const result = useMemo(() => {
    try { return { codes: parseAscii(source.raw, source.radix), error: '' }; }
    catch (error) { return { codes: [] as number[], error: (error as Error).message }; }
  }, [source]);

  return (
    <div className="space-y-4">
      <p className="text-gray-400 text-sm">编辑文本或任意进制数值，其余字段自动转换。数值之间使用空格、换行、逗号或分号分隔。</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {FORMATS.map((format) => {
          const isSource = source.id === format.id;
          const value = isSource ? source.raw : result.error ? '' : format.radix === 0
            ? result.codes.map((code) => String.fromCharCode(code)).join('')
            : result.codes.map((code) => code.toString(format.radix).toUpperCase().padStart(format.radix === 2 ? 8 : format.radix === 16 ? 2 : format.radix === 8 ? 3 : 1, '0')).join(' ');
          return (
            <div key={format.id} className={format.radix === 0 ? 'sm:col-span-2' : ''}>
              <label htmlFor={`ascii-${format.id}`} className="block text-gray-300 text-sm mb-1">{format.label}</label>
              <textarea
                id={`ascii-${format.id}`} value={value} rows={4} spellCheck={false}
                onChange={(event) => setSource({ id: format.id, radix: format.radix, raw: event.target.value })}
                className={`w-full px-3 py-2 rounded-lg border text-sm font-mono resize-y focus:border-orange-500 focus:outline-none ${isSource ? 'bg-gray-700 text-white border-gray-600' : 'bg-gray-700/50 text-orange-400 border-gray-600'}`}
              />
            </div>
          );
        })}
      </div>
      {result.error && <p role="alert" className="text-red-400 text-xs">{result.error}</p>}
      <p className="text-gray-500 text-xs">标准 ASCII 范围为 0–127，不支持中文。空格、制表符及换行参与转换；控制码会保留，部分控制字符不可见。十六进制无需 0x 前缀，每个数值对应一个字符。</p>
      <button type="button" onClick={() => setSource({ id: 'text', radix: 0, raw: '' })} className="px-3 py-2 text-sm text-gray-300 bg-gray-700 rounded-lg hover:bg-gray-600">清空</button>
    </div>
  );
};
