import React, { useState, useCallback } from 'react';

type TempUnitKey = 'C' | 'F' | 'K' | 'R';

interface TempUnit {
  key: TempUnitKey;
  label: string;
  suffix: string;
}

const TEMP_UNITS: TempUnit[] = [
  { key: 'C', label: '摄氏度', suffix: '°C' },
  { key: 'F', label: '华氏度', suffix: '°F' },
  { key: 'K', label: '开尔文', suffix: 'K' },
  { key: 'R', label: '兰氏度', suffix: '°R' },
];

const PRESETS = [
  { label: '-40°C = -40°F', value: -40 },
  { label: '0°C (水结冰)', value: 0 },
  { label: '25°C (室温)', value: 25 },
  { label: '37°C (体温)', value: 37 },
  { label: '100°C (水沸腾)', value: 100 },
  { label: '273.15°C (0K)', value: 273.15 },
];

/**
 * 将摄氏度转换为目标单位
 */
function fromCelsius(celsius: number, target: TempUnitKey): number {
  switch (target) {
    case 'C':
      return celsius;
    case 'F':
      return celsius * 9 / 5 + 32;
    case 'K':
      return celsius + 273.15;
    case 'R':
      return (celsius + 273.15) * 9 / 5;
    default:
      return celsius;
  }
}

/**
 * 将任意单位转换为摄氏度
 */
function toCelsius(value: number, source: TempUnitKey): number {
  switch (source) {
    case 'C':
      return value;
    case 'F':
      return (value - 32) * 5 / 9;
    case 'K':
      return value - 273.15;
    case 'R':
      return value * 5 / 9 - 273.15;
    default:
      return value;
  }
}

function formatValue(val: number): string {
  if (!isFinite(val) || isNaN(val)) return '--';
  if (val === 0) return '0';
  return parseFloat(val.toPrecision(8)).toString();
}

function getModeLabel(source: TempUnitKey): string {
  const unit = TEMP_UNITS.find((u) => u.key === source);
  return unit ? `以 ${unit.suffix} 为输入源` : '';
}

export const TemperatureConverter: React.FC = () => {
  // 用 Record 存储每个单位的当前显示值
  const [values, setValues] = useState<Record<TempUnitKey, string>>({
    C: '25',
    F: '77',
    K: '298.15',
    R: '536.67',
  });
  const [source, setSource] = useState<TempUnitKey>('C');

  const handleChange = useCallback(
    (key: TempUnitKey, raw: string) => {
      setSource(key);

      const num = parseFloat(raw);
      if (isNaN(num) || raw === '' || raw === '-') {
        // 如果输入无效，只更新当前字段，其他保持原值
        setValues((prev) => {
          const updated = { ...prev, [key]: raw };
          return updated;
        });
        return;
      }

      const celsius = toCelsius(num, key);
      const newValues: Record<TempUnitKey, string> = { C: '', F: '', K: '', R: '' };
      for (const unit of TEMP_UNITS) {
        if (unit.key === key) {
          newValues[unit.key] = raw;
        } else {
          newValues[unit.key] = formatValue(fromCelsius(celsius, unit.key));
        }
      }
      setValues(newValues);
    },
    []
  );

  const handlePresetClick = useCallback(
    (preset: typeof PRESETS[number]) => {
      // 预设值以摄氏度为基准
      const celsius = preset.value;
      const newValues: Record<TempUnitKey, string> = { C: '', F: '', K: '', R: '' };
      for (const unit of TEMP_UNITS) {
        newValues[unit.key] = formatValue(fromCelsius(celsius, unit.key));
      }
      setValues(newValues);
      setSource('C');
    },
    []
  );

  return (
    <div className="space-y-4">
      {/* Mode Indicator */}
      <div className="mb-4">
        <span className="text-gray-500 text-xs">{getModeLabel(source)}</span>
      </div>

      {/* Three Input Fields */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        {TEMP_UNITS.map((unit) => {
          const isSource = source === unit.key;
          return (
            <div key={unit.key}>
              <label className="text-gray-300 text-sm mb-1 block">{unit.label}</label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="decimal"
                  value={values[unit.key]}
                  onChange={(e) => handleChange(unit.key, e.target.value)}
                  className={
                    isSource
                      ? 'bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm w-full'
                      : 'bg-gray-700/50 text-orange-400 font-mono px-3 py-2 rounded-lg border border-gray-600 cursor-default text-sm w-full'
                  }
                  onFocus={() => {
                    // 点击只读字段时，自动切换为输入源
                    if (!isSource) {
                      const current = values[unit.key];
                      handleChange(unit.key, current);
                    }
                  }}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none">
                  {unit.suffix}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Presets */}
      <div className="flex flex-wrap gap-2 mb-2">
        <span className="text-gray-500 text-xs leading-6">常用参考点：</span>
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            onClick={() => handlePresetClick(preset)}
            className="bg-gray-700 hover:bg-gray-600 text-gray-300 text-xs px-2 py-1 rounded cursor-pointer whitespace-nowrap"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
};
