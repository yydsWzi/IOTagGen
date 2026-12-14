/**
 * 工程师小工具页面
 *
 * 包含常用换算、校验、表格和 STEP7 辅助工具。
 */

import { useState, useMemo, useCallback } from 'react';
import { SessionPanel } from '../components/SessionPanel';
import { Wrench, HardDrive, Zap, ArrowRight, ShieldCheck, Gauge, Thermometer, Table, Cpu, Binary, ArrowLeftRight, MonitorCog, Calculator } from 'lucide-react';
import { ModbusCRC16 } from '../components/tools/ModbusCRC16';
import { PressureConverter } from '../components/tools/PressureConverter';
import { TemperatureConverter } from '../components/tools/TemperatureConverter';
import { RadixConverter } from '../components/tools/RadixConverter';
import { RegisterOrderTool } from '../components/tools/RegisterOrderTool';
import { AsciiConverter } from '../components/tools/AsciiConverter';
import { TableToolGroup } from '../components/tools/TableToolGroup';
import { Step7BlockTool } from '../components/tools/Step7BlockTool';
import { InTouchToolGroup } from '../components/tools/InTouchToolGroup';
import { PO415HCalculator } from '../components/tools/PO415HCalculator';

// ─── 通用工具 ───────────────────────────────────────────────

/** 保留最多 4 位小数并去除末尾零 */
function formatNumber(value: number): string {
  const fixed = value.toFixed(4);
  return parseFloat(fixed).toLocaleString('en-US', {
    maximumFractionDigits: 4,
    useGrouping: true,
  });
}

// ─── 数据大小单位定义 ───────────────────────────────────────

type DataUnit = 'Bit' | 'Byte' | 'KB' | 'MB' | 'GB' | 'TB' | 'PB';

interface DataUnitDef {
  key: DataUnit;
  label: string;
  /** 该单位相对于 Bit 的倍数 */
  bits: number;
}

const DATA_UNITS: DataUnitDef[] = [
  { key: 'Bit', label: 'Bit', bits: 1 },
  { key: 'Byte', label: 'Byte', bits: 8 },
  { key: 'KB', label: 'KB', bits: 8 * 1024 },
  { key: 'MB', label: 'MB', bits: 8 * 1024 ** 2 },
  { key: 'GB', label: 'GB', bits: 8 * 1024 ** 3 },
  { key: 'TB', label: 'TB', bits: 8 * 1024 ** 4 },
  { key: 'PB', label: 'PB', bits: 8 * 1024 ** 5 },
];

// ─── 量程预设 ───────────────────────────────────────────────

interface RangePreset {
  label: string;
  min: number;
  max: number;
}

const RANGE_PRESETS: RangePreset[] = [
  { label: '0 ~ 100 (bar)', min: 0, max: 100 },
  { label: '0 ~ 1.6 MPa（压力）', min: 0, max: 1.6 },
  { label: '0 ~ 500 L/min（流量）', min: 0, max: 500 },
  { label: '-50 ~ 150 °C（温度）', min: -50, max: 150 },
  { label: '-15 ~ 250 Psi（压力）', min: -15, max: 250 },
  { label: '0 ~ 1000 ℃（高温）', min: 0, max: 1000 },
  { label: '0 ~ 10 V（电压）', min: 0, max: 10 },
];

// ─── 数据大小计算器组件 ─────────────────────────────────────

const DataSizeConverter = () => {
  const [values, setValues] = useState<Record<DataUnit, string>>(() => {
    // 初始值：1 MB，计算其他单位
    const initMB = 1;
    const totalBits = initMB * (8 * 1024 ** 2);
    const init: Record<DataUnit, string> = {
      Bit: '0',
      Byte: '0',
      KB: '0',
      MB: '1',
      GB: '0',
      TB: '0',
      PB: '0',
    };
    for (const unit of DATA_UNITS) {
      if (unit.key !== 'MB') {
        init[unit.key] = formatNumber(totalBits / unit.bits);
      }
    }
    return init;
  });
  const [source, setSource] = useState<DataUnit>('MB');

  const handleChange = useCallback(
    (key: DataUnit, raw: string) => {
      setSource(key);
      const num = parseFloat(raw);
      const next: Record<DataUnit, string> = { ...values, [key]: raw };
      if (isNaN(num) || raw.trim() === '') {
        // 无效输入：只更新源字段，其余清空
        for (const unit of DATA_UNITS) {
          if (unit.key !== key) next[unit.key] = '';
        }
      } else {
        const sourceDef = DATA_UNITS.find((u) => u.key === key)!;
        const totalBits = num * sourceDef.bits;
        for (const unit of DATA_UNITS) {
          if (unit.key !== key) {
            next[unit.key] = formatNumber(totalBits / unit.bits);
          }
        }
      }
      setValues(next);
    },
    [values],
  );

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {DATA_UNITS.map((unit) => {
        const isSource = unit.key === source;
        return (
          <div key={unit.key}>
            <label className="block text-gray-300 text-sm mb-1">{unit.label}</label>
            <input
              type="text"
              inputMode="decimal"
              value={values[unit.key]}
              onChange={(e) => handleChange(unit.key, e.target.value)}
              onFocus={() => { if (!isSource) setSource(unit.key); }}
              className={`w-full px-3 py-2 rounded-lg border text-sm ${
                isSource
                  ? 'bg-gray-700 text-white border-gray-600 focus:border-orange-500 focus:outline-none'
                  : 'bg-gray-700/50 text-orange-400 font-mono border-gray-600 cursor-default'
              }`}
            />
          </div>
        );
      })}
    </div>
  );
};

// ─── 信号转换器组件 ─────────────────────────────────────────

type SignalSource = 'ma' | 'analog' | 'engineering';

const SignalConverter: React.FC = () => {
  const [values, setValues] = useState<Record<SignalSource, string>>({
    ma: '',
    analog: '',
    engineering: '',
  });
  const [source, setSource] = useState<SignalSource>('ma');

  // 模拟量范围（默认 Siemens 标准）
  const [analogLo, setAnalogLo] = useState('5530');
  const [analogHi, setAnalogHi] = useState('27648');

  // 工程量范围
  const [engLo, setEngLo] = useState('0');
  const [engHi, setEngHi] = useState('100');
  const [engUnit, setEngUnit] = useState('');

  // 解析后的模拟量范围
  const analogRange = useMemo(() => {
    const lo = parseFloat(analogLo);
    const hi = parseFloat(analogHi);
    if (isNaN(lo) || isNaN(hi) || lo >= hi) return null;
    return { lo, hi };
  }, [analogLo, analogHi]);

  // 解析后的工程量范围
  const engRange = useMemo(() => {
    const lo = parseFloat(engLo);
    const hi = parseFloat(engHi);
    if (isNaN(lo) || isNaN(hi) || lo >= hi) return null;
    return { lo, hi };
  }, [engLo, engHi]);

  // 当任一字段被编辑时，计算其他两个字段的值
  const handleChange = useCallback(
    (key: SignalSource, raw: string) => {
      setSource(key);

      const num = parseFloat(raw);
      if (isNaN(num) || raw.trim() === '') {
        // 输入无效时，只更新当前字段，清空其他字段
        setValues((prev) => {
          const updated = { ...prev, [key]: raw };
          return updated;
        });
        return;
      }

      if (!analogRange || !engRange) return;

      const r: { ma: string; analog: string; engineering: string } = {
        ma: '',
        analog: '',
        engineering: '',
      };

      if (key === 'ma') {
        const ma = num;
        r.ma = raw;
        r.analog = Math.round(((ma - 4) / (20 - 4)) * (analogRange.hi - analogRange.lo) + analogRange.lo).toString();
        r.engineering = formatNumber(((ma - 4) / (20 - 4)) * (engRange.hi - engRange.lo) + engRange.lo);
      } else if (key === 'analog') {
        const analog = num;
        r.analog = raw;
        r.ma = formatNumber(((analog - analogRange.lo) / (analogRange.hi - analogRange.lo)) * (20 - 4) + 4);
        r.engineering = formatNumber(((analog - analogRange.lo) / (analogRange.hi - analogRange.lo)) * (engRange.hi - engRange.lo) + engRange.lo);
      } else {
        const eng = num;
        r.engineering = raw;
        r.ma = formatNumber(((eng - engRange.lo) / (engRange.hi - engRange.lo)) * (20 - 4) + 4);
        r.analog = Math.round(((analogRange.hi - analogRange.lo) / (engRange.hi - engRange.lo)) * (eng - engRange.lo) + analogRange.lo).toString();
      }

      setValues(r);
    },
    [analogRange, engRange],
  );

  // 验证信息：基于 source 字段的值进行验证
  const validation = useMemo(() => {
    const result: { type: 'warning' | 'error' | 'none'; message: string } = {
      type: 'none',
      message: '',
    };

    const raw = values[source];
    const v = parseFloat(raw);

    if (raw.trim() !== '' && isNaN(v)) {
      return { type: 'error' as const, message: '请输入有效数值' };
    }

    if (raw.trim() !== '' && !isNaN(v)) {
      if (source === 'ma') {
        if (v < 4 || v > 20) {
          return { type: 'warning' as const, message: '注意：mA 信号超出 4-20mA 标准范围' };
        }
      } else if (source === 'analog' && analogRange) {
        if (v < analogRange.lo || v > analogRange.hi) {
          return { type: 'error' as const, message: `模拟量超出范围 ${analogRange.lo} ~ ${analogRange.hi}` };
        }
      } else if (source === 'engineering' && engRange) {
        if (v < engRange.lo || v > engRange.hi) {
          return { type: 'error' as const, message: `工程量超出范围 ${engRange.lo} ~ ${engRange.hi}` };
        }
      }
    }

    return result;
  }, [source, values, analogRange, engRange]);

  const handlePresetChange = (preset: RangePreset) => {
    setEngLo(String(preset.min));
    setEngHi(String(preset.max));
    // 从预设标签中提取单位
    const match = preset.label.match(/\)\s*$/);
    if (match) {
      const beforeParen = preset.label.substring(0, preset.label.lastIndexOf(')'));
      const unitMatch = beforeParen.match(/([^\s\d~-]+)$/);
      setEngUnit(unitMatch ? unitMatch[1] : '');
    } else {
      const unitMatch = preset.label.match(/([^\s\d~-]+)$/);
      setEngUnit(unitMatch ? unitMatch[1] : '');
    }
  };

  const displayUnit = engUnit.trim();

  return (
    <div className="space-y-4">
      {/* 输入区域 — 三个字段同时可编辑 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* mA */}
        <div>
          <label className="block text-gray-300 text-sm mb-1">电流 (mA)</label>
          <input
            type="text"
            inputMode="decimal"
            value={values.ma}
            onChange={(e) => handleChange('ma', e.target.value)}
            placeholder="输入 4-20"
            onFocus={() => { if (source !== 'ma') handleChange('ma', values.ma); }}
            className={`w-full px-3 py-2 rounded-lg border text-sm ${
              source === 'ma'
                ? 'bg-gray-700 text-white border-gray-600 focus:border-orange-500 focus:outline-none'
                : 'bg-gray-700/50 text-orange-400 font-mono border-gray-600 cursor-default'
            }`}
          />
        </div>

        {/* 模拟量 */}
        <div>
          <label className="block text-gray-300 text-sm mb-1">模拟量 (Raw)</label>
          <input
            type="text"
            inputMode="decimal"
            value={values.analog}
            onChange={(e) => handleChange('analog', e.target.value)}
            placeholder="输入模拟量"
            onFocus={() => { if (source !== 'analog') handleChange('analog', values.analog); }}
            className={`w-full px-3 py-2 rounded-lg border text-sm ${
              source === 'analog'
                ? 'bg-gray-700 text-white border-gray-600 focus:border-orange-500 focus:outline-none'
                : 'bg-gray-700/50 text-orange-400 font-mono border-gray-600 cursor-default'
            }`}
          />
        </div>

        {/* 工程量 */}
        <div>
          <label className="block text-gray-300 text-sm mb-1">
            工程量{displayUnit ? ` (${displayUnit})` : ''}
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={values.engineering}
            onChange={(e) => handleChange('engineering', e.target.value)}
            placeholder="输入工程量"
            onFocus={() => { if (source !== 'engineering') handleChange('engineering', values.engineering); }}
            className={`w-full px-3 py-2 rounded-lg border text-sm ${
              source === 'engineering'
                ? 'bg-gray-700 text-white border-gray-600 focus:border-orange-500 focus:outline-none'
                : 'bg-gray-700/50 text-orange-400 font-mono border-gray-600 cursor-default'
            }`}
          />
        </div>
      </div>

      {/* 输入验证提示 */}
      {validation.type !== 'none' && (
        <p
          className={`text-xs ${
            validation.type === 'warning' ? 'text-yellow-400' : 'text-red-400'
          }`}
        >
          {validation.message}
        </p>
      )}

      {/* 范围设置 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* 模拟量范围 */}
        <div className="bg-gray-700/30 rounded-lg p-3 space-y-2">
          <p className="text-gray-300 text-sm font-medium">模拟量范围</p>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <label className="block text-gray-400 text-xs mb-1">SPN_LO</label>
              <input
                type="number"
                step="1"
                value={analogLo}
                onChange={(e) => setAnalogLo(e.target.value)}
                className="w-full bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
              />
            </div>
            <ArrowRight size={16} className="text-gray-400 mt-4" />
            <div className="flex-1">
              <label className="block text-gray-400 text-xs mb-1">SPN_HI</label>
              <input
                type="number"
                step="1"
                value={analogHi}
                onChange={(e) => setAnalogHi(e.target.value)}
                className="w-full bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
              />
            </div>
          </div>
          {!analogRange && analogLo.trim() !== '' && analogHi.trim() !== '' && (
            <p className="text-red-400 text-xs">模拟量范围无效：下限必须小于上限</p>
          )}
        </div>

        {/* 工程量范围 */}
        <div className="bg-gray-700/30 rounded-lg p-3 space-y-2">
          <p className="text-gray-300 text-sm font-medium">工程量范围</p>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <label className="block text-gray-400 text-xs mb-1">量程下限</label>
              <input
                type="number"
                step="any"
                value={engLo}
                onChange={(e) => setEngLo(e.target.value)}
                className="w-full bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
              />
            </div>
            <ArrowRight size={16} className="text-gray-400 mt-4" />
            <div className="flex-1">
              <label className="block text-gray-400 text-xs mb-1">量程上限</label>
              <input
                type="number"
                step="any"
                value={engHi}
                onChange={(e) => setEngHi(e.target.value)}
                className="w-full bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
              />
            </div>
            <div className="w-20">
              <label className="block text-gray-400 text-xs mb-1">单位</label>
              <input
                type="text"
                value={engUnit}
                onChange={(e) => setEngUnit(e.target.value)}
                placeholder="单位"
                className="w-full bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
              />
            </div>
          </div>
          <div>
            <select
              value=""
              onChange={(e) => {
                const preset = RANGE_PRESETS.find((p) => p.label === e.target.value);
                if (preset) handlePresetChange(preset);
              }}
              className="bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm w-full"
            >
              <option value="">常用预设</option>
              {RANGE_PRESETS.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          {!engRange && engLo.trim() !== '' && engHi.trim() !== '' && (
            <p className="text-red-400 text-xs">工程量范围无效：下限必须小于上限</p>
          )}
        </div>
      </div>

    </div>
  );
};

// ─── 页面主组件 ─────────────────────────────────────────────

type ToolId = 'signal' | 'pressure' | 'temperature' | 'data-size' | 'radix' | 'register-order' | 'ascii' | 'modbus-crc' | 'table-tools' | 'po-410h' | 'intouch-tools' | 'step7-block';

interface ToolTab {
  id: ToolId;
  icon: React.ElementType;
  label: string;
}

const PRIMARY_TOOL_TABS: ToolTab[] = [
  { id: 'signal', icon: Zap, label: '信号转换' },
  { id: 'pressure', icon: Gauge, label: '压力换算' },
  { id: 'temperature', icon: Thermometer, label: '温度换算' },
  { id: 'data-size', icon: HardDrive, label: '数据大小' },
  { id: 'radix', icon: Binary, label: '进制换算' },
  { id: 'register-order', icon: ArrowLeftRight, label: '寄存器字序核查' },
  { id: 'ascii', icon: Binary, label: 'ASCII 码转换' },
  { id: 'modbus-crc', icon: ShieldCheck, label: 'CRC16校验' },
  { id: 'table-tools', icon: Table, label: '表格工具' },
];

const SECONDARY_TOOL_TABS: ToolTab[] = [
  { id: 'po-410h', icon: Calculator, label: '410-5H PO计算' },
  { id: 'intouch-tools', icon: MonitorCog, label: 'InTouch工具' },
  { id: 'step7-block', icon: Cpu, label: 'STEP7工具' },
];

const TOOL_TABS = [...PRIMARY_TOOL_TABS, ...SECONDARY_TOOL_TABS];

export const EngineerToolsPage = () => {
  const [activeTool, setActiveTool] = useState<ToolId>('signal');

  const renderTool = (id: ToolId) => {
    switch (id) {
      case 'data-size':
        return <DataSizeConverter />;
      case 'radix':
        return <RadixConverter />;
      case 'register-order':
        return <RegisterOrderTool />;
      case 'ascii':
        return <AsciiConverter />;
      case 'signal':
        return <SignalConverter />;
      case 'modbus-crc':
        return <ModbusCRC16 />;
      case 'pressure':
        return <PressureConverter />;
      case 'temperature':
        return <TemperatureConverter />;
      case 'table-tools':
        return <TableToolGroup />;
      case 'po-410h':
        return <PO415HCalculator />;
      case 'step7-block':
        return <Step7BlockTool />;
      case 'intouch-tools':
        return <InTouchToolGroup />;
    }
  };

  const activeTab = TOOL_TABS.find(t => t.id === activeTool)!;

  return (
    <div className="p-6 space-y-4">
      {/* 页面标题 */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-orange-500/10 rounded-lg">
          <Wrench className="text-orange-400" size={24} />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">工程师小工具</h1>
          <p className="text-gray-400 text-sm">自控工程师常用计算工具</p>
        </div>
      </div>

      {/* 工具导航第一行 */}
      <div className="grid grid-cols-9 gap-1 bg-gray-800 rounded-xl p-1.5 border border-gray-700">
        {PRIMARY_TOOL_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTool === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTool(tab.id)}
              className={`flex min-w-0 items-center justify-center gap-2 px-1 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-orange-500 text-white'
                  : 'text-gray-400 hover:bg-gray-700 hover:text-white'
              }`}
            >
              <Icon size={16} className="flex-shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 工具导航第二行 */}
      <div className="grid grid-cols-9 gap-1 bg-gray-800 rounded-xl p-1.5 border border-gray-700">
        {SECONDARY_TOOL_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTool === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTool(tab.id)}
              className={`flex min-w-0 items-center justify-center gap-2 px-1 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-orange-500 text-white'
                  : 'text-gray-400 hover:bg-gray-700 hover:text-white'
              }`}
            >
              <Icon size={16} className="flex-shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 工具内容区域 */}
      <div className="bg-gray-800 rounded-xl border border-gray-700 p-6">
        <div className="flex items-center gap-2 mb-4">
          {(() => { const Icon = activeTab.icon; return <Icon className="text-orange-400" size={20} />; })()}
          <h2 className="text-white font-semibold text-base">{activeTab.label}</h2>
        </div>
        {TOOL_TABS.map(({ id }) => (
          <SessionPanel key={id} active={activeTool === id}>{renderTool(id)}</SessionPanel>
        ))}
      </div>
    </div>
  );
};
