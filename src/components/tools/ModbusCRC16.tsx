import React, { useState, useMemo, useCallback } from 'react';
import { Copy, Check } from 'lucide-react';

function crc16Modbus(data: Uint8Array): number {
  let crc = 0xFFFF;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) {
      if (crc & 0x0001) {
        crc = (crc >> 1) ^ 0xA001;
      } else {
        crc >>= 1;
      }
    }
  }
  return crc;
}

function parseHexString(input: string): { bytes: Uint8Array; error: string | null } {
  const cleaned = input.replace(/\s+/g, '').replace(/[^0-9a-fA-F]/g, '');
  if (cleaned.length === 0) {
    return { bytes: new Uint8Array(0), error: null };
  }
  if (cleaned.length % 2 !== 0) {
    return { bytes: new Uint8Array(0), error: '十六进制字符串长度必须为偶数' };
  }
  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    const val = parseInt(cleaned.substring(i * 2, i * 2 + 2), 16);
    if (isNaN(val)) {
      return { bytes: new Uint8Array(0), error: '包含无效的十六进制字符' };
    }
    bytes[i] = val;
  }
  return { bytes, error: null };
}

function formatBytes(bytes: Uint8Array, separator: string = ' '): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(separator);
}

const PRESETS = [
  { label: '读取从站1的10个保持寄存器', data: '01 03 00 00 00 0A' },
  { label: '读取从站1的1个保持寄存器', data: '01 03 00 00 00 01' },
  { label: '写值3到从站1寄存器1', data: '01 06 00 01 00 03' },
  { label: '读取从站2的2个输入寄存器', data: '02 04 00 00 00 02' },
];

const CopyButton: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, [text]);

  if (!text) return null;

  return (
    <button
      onClick={handleCopy}
      className="text-gray-400 hover:text-orange-400 transition-colors"
      title="复制"
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
};

export const ModbusCRC16: React.FC = () => {
  const [input, setInput] = useState('');

  const result = useMemo(() => {
    const { bytes, error } = parseHexString(input);
    if (error) return { error };
    if (bytes.length === 0) return { crc: 0, lowByte: '', highByte: '', littleEndian: '', bigEndian: '', fullFrame: '', empty: true };

    const crc = crc16Modbus(bytes);
    const crcLow = crc & 0xFF;
    const crcHigh = (crc >> 8) & 0xFF;

    const lowByte = crcLow.toString(16).toUpperCase().padStart(2, '0');
    const highByte = crcHigh.toString(16).toUpperCase().padStart(2, '0');
    const littleEndian = `${lowByte} ${highByte}`;
    const bigEndian = `${highByte} ${lowByte}`;

    const fullFrameBytes = new Uint8Array([...bytes, crcLow, crcHigh]);
    const fullFrame = formatBytes(fullFrameBytes);

    return { crc, lowByte, highByte, littleEndian, bigEndian, fullFrame, empty: false };
  }, [input]);

  const handlePreset = useCallback((data: string) => {
    setInput(data);
  }, []);

  return (
    <div className="space-y-4">
      {/* Input Area */}
      <div className="mb-4">
        <label className="block text-gray-300 text-sm mb-1.5">输入十六进制数据</label>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="输入十六进制字符串，如: 01 03 00 00 00 0A 或 01030000000A"
          className="w-full bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm font-mono h-20 resize-none placeholder-gray-500"
        />
        {result.error && <p className="text-red-400 text-xs mt-1">{result.error}</p>}
      </div>

      {/* Results */}
      {!result.empty && !result.error && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          {/* CRC Little-Endian (standard Modbus) */}
          <div className="bg-gray-700/50 rounded-lg p-3">
            <div className="flex items-center justify-between mb-1">
              <span className="text-gray-300 text-sm">CRC (Modbus 小端序)</span>
              <CopyButton text={result.littleEndian} />
            </div>
            <p className="text-orange-400 font-mono text-lg font-medium">{result.littleEndian}</p>
            <p className="text-gray-400 text-xs mt-0.5">
              低字节: {result.lowByte} 高字节: {result.highByte}
            </p>
          </div>

          {/* Full Frame */}
          <div className="bg-gray-700/50 rounded-lg p-3">
            <div className="flex items-center justify-between mb-1">
              <span className="text-gray-300 text-sm">完整报文</span>
              <CopyButton text={result.fullFrame} />
            </div>
            <p className="text-orange-400 font-mono text-lg font-medium break-all">{result.fullFrame}</p>
            <p className="text-gray-400 text-xs mt-0.5">原始数据 + CRC</p>
          </div>

          {/* CRC Big-Endian */}
          <div className="bg-gray-700/50 rounded-lg p-3">
            <div className="flex items-center justify-between mb-1">
              <span className="text-gray-300 text-sm">CRC (大端序)</span>
              <CopyButton text={result.bigEndian} />
            </div>
            <p className="text-orange-400 font-mono text-lg font-medium">{result.bigEndian}</p>
            <p className="text-gray-400 text-xs mt-0.5">高字节在前</p>
          </div>
        </div>
      )}

      {/* Preset Examples */}
      <div>
        <span className="text-gray-400 text-xs mr-2">常用示例:</span>
        <div className="inline-flex flex-wrap gap-1.5 mt-1">
          {PRESETS.map((preset) => (
            <button
              key={preset.data}
              onClick={() => handlePreset(preset.data)}
              className="bg-gray-700 hover:bg-gray-600 text-gray-300 text-xs px-2 py-1 rounded transition-colors"
              title={preset.label}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
