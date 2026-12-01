import React, { useState, useCallback } from 'react';

const PRESSURE_UNITS = [
  { key: 'Pa', label: 'Pa (帕斯卡)', factor: 1 },
  { key: 'kPa', label: 'kPa (千帕)', factor: 1000 },
  { key: 'MPa', label: 'MPa (兆帕)', factor: 1e6 },
  { key: 'bar', label: 'bar (巴)', factor: 1e5 },
  { key: 'mbar', label: 'mbar (毫巴)', factor: 100 },
  { key: 'kgf_cm2', label: 'kgf/cm\u00B2 (公斤力)', factor: 98066.5 },
  { key: 'atm', label: 'atm (标准大气压)', factor: 101325 },
  { key: 'mmHg', label: 'mmHg (毫米汞柱)', factor: 133.322 },
  { key: 'psi', label: 'psi (磅/平方英寸)', factor: 6894.76 },
  { key: 'mmH2O', label: 'mmH\u2082O (毫米水柱)', factor: 9.80665 },
  { key: 'inH2O', label: 'inH\u2082O (英寸水柱)', factor: 249.089 },
  { key: 'Torr', label: 'Torr (托)', factor: 133.322 },
];

const QUICK_PRESETS = [
  { label: '0.1 MPa (1 bar, 常用气源)', value: 0.1, unit: 'MPa' },
  { label: '0.6 MPa (6 bar, 仪用气源)', value: 0.6, unit: 'MPa' },
  { label: '1.0 MPa (10 bar, 液压)', value: 1.0, unit: 'MPa' },
  { label: '0.101325 MPa (1 atm, 标准大气压)', value: 0.101325, unit: 'MPa' },
];

function formatValue(val: number): string {
  if (!isFinite(val) || isNaN(val)) return '--';
  if (val === 0) return '0';

  // Use up to 6 significant figures
  const sig = 6;
  const magnitude = Math.floor(Math.log10(Math.abs(val)));
  const decimals = Math.max(0, sig - 1 - magnitude);

  let formatted = val.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });

  // Remove trailing zeros after decimal point (within the locale string)
  // Since toLocaleString may produce commas, we handle carefully
  const parts = formatted.split('.');
  if (parts.length === 2) {
    parts[1] = parts[1].replace(/0+$/, '');
    formatted = parts[1].length === 0 ? parts[0] : parts.join('.');
  }

  return formatted;
}

const computeAllValues = (sourceKey: string, num: number): Record<string, string> => {
  const source = PRESSURE_UNITS.find((u) => u.key === sourceKey);
  if (!source) return {};
  const valueInPa = num * source.factor;
  const result: Record<string, string> = {};
  for (const unit of PRESSURE_UNITS) {
    result[unit.key] = formatValue(valueInPa / unit.factor);
  }
  return result;
};

const initialSource = 'MPa';
const initialNum = 0.1;
const initialValues = computeAllValues(initialSource, initialNum);

export const PressureConverter: React.FC = () => {
  const [values, setValues] = useState<Record<string, string>>(() => ({
    ...initialValues,
    [initialSource]: String(initialNum),
  }));
  const [source, setSource] = useState<string>(initialSource);

  const handleChange = useCallback(
    (key: string, raw: string) => {
      const num = parseFloat(raw);
      if (isNaN(num)) {
        setValues((prev) => ({ ...prev, [key]: raw }));
        return;
      }
      setSource(key);
      const computed = computeAllValues(key, num);
      setValues((prev) => ({ ...computed, [key]: raw }));
    },
    [],
  );

  const handleFocus = useCallback((key: string) => {
    setSource(key);
  }, []);

  const handlePresetClick = useCallback((preset: typeof QUICK_PRESETS[0]) => {
    setSource(preset.unit);
    const computed = computeAllValues(preset.unit, preset.value);
    setValues((prev) => ({ ...computed, [preset.unit]: String(preset.value) }));
  }, []);

  return (
    <div className="space-y-4">
      {/* Quick Presets */}
      <div className="flex flex-wrap gap-2 mb-4">
        {QUICK_PRESETS.map((preset) => (
          <button
            key={preset.label}
            onClick={() => handlePresetClick(preset)}
            className="bg-gray-700 hover:bg-gray-600 text-gray-300 text-xs px-2 py-1 rounded whitespace-nowrap cursor-pointer"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* All Units Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
        {PRESSURE_UNITS.map((unit) => {
          const isSource = unit.key === source;
          return (
            <div
              key={unit.key}
              className={`rounded-lg px-3 py-2 ${
                isSource
                  ? 'bg-orange-500/10 border border-orange-500/30'
                  : 'bg-gray-700/50'
              }`}
            >
              <div className="text-gray-300 text-xs mb-0.5 truncate">{unit.label}</div>
              <input
                type="text"
                inputMode="decimal"
                value={values[unit.key] ?? ''}
                onChange={(e) => handleChange(unit.key, e.target.value)}
                onFocus={() => handleFocus(unit.key)}
                className={`w-full bg-transparent text-sm truncate outline-none ${
                  isSource
                    ? 'text-white'
                    : 'text-orange-400 font-mono'
                }`}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};
