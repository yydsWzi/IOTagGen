import type { DeviceTypeConfig, PresetPointConfig } from '../../types';
import { generateDevicePoints } from './TagNameGenerator';
import { applyDevicePreset } from './DevicePresetRemark';

export type AnalogWiring = 'signal' | 'powered' | 'four-wire' | 'loop';
export const ANALOG_WIRING = {
  signal: { label: '+ / −', cores: 2 },
  powered: { label: '24V / + / −', cores: 3 },
  'four-wire': { label: '独立 0V（四芯：24V / + / − / 0V）', cores: 4 },
  loop: { label: '两线制变送器（24V / +）', cores: 2 },
} satisfies Record<AnalogWiring, { label: string; cores: number }>;

export interface SignalCableOptions {
  section: number;
  usedCable?: SignalCableSegment[];
  diCommonTerminal: boolean;
  doCommonTerminal: boolean;
  layout: 'auto' | 'single' | 'split';
  analog: Partial<Record<string, AnalogWiring>>;
  useDetectorPanel?: boolean;
  separateCrackerPower?: boolean;
}

export interface SignalCableSegment {
  type: 'KVVR' | 'KVVRP';
  cores: number;
  section: number;
}

export const SIGNAL_CABLE_FORMAT = 'KVVR 6*1mm² 或 KVVR 6*1mm² + KVVRP 2*1mm²';

export function parseSignalCable(value: string): SignalCableSegment[] | null {
  const segments: SignalCableSegment[] = [];
  for (const part of value.split(' + ')) {
    const match = /^(KVVRP?) ([1-9]\d*)\*((?:0|[1-9]\d*)(?:\.\d+)?)(?:mm²)?$/.exec(part);
    if (!match || match[0] !== part) return null;
    const cores = Number(match[2]);
    const section = Number(match[3]);
    if (!Number.isSafeInteger(cores) || !isSignalCableSection(section)) return null;
    segments.push({ type: match[1] === 'KVVRP' ? 'KVVRP' : 'KVVR', cores, section });
  }
  return Number.isSafeInteger(segments.reduce((total, segment) => total + segment.cores, 0)) ? segments : null;
}

export function formatSignalCable(segments: SignalCableSegment[]): string {
  return segments.map(({ type, cores, section }) => `${type} ${cores}*${section}mm²`).join(' + ');
}

export const isSignalCableSection = (value: unknown): value is number =>
  typeof value === 'number' && value > 0 && /^\d+(?:\.\d+)?$/.test(String(value));

export const DEFAULT_SIGNAL_SECTION = 1;
export const isValveSignalDevice = (name: string) => ['VDB', 'VDP', 'VMB', 'VMP'].includes(name);
const signalOnlyAI = new Set(['SEI', 'VDB', 'VMB', 'VDP']);
const defaultsToDICommon = (name: string) => ['DET', 'VDB', 'VDP', 'VMB', 'VMP'].includes(name);

export function normalizeSignalCableOptions(name: string, options: SignalCableOptions): SignalCableOptions {
  return name.trim().toUpperCase() === 'EMO'
    ? { ...options, diCommonTerminal: false, doCommonTerminal: false } : options;
}

export function defaultSignalCableOptions(name: string, section = DEFAULT_SIGNAL_SECTION): SignalCableOptions {
  return {
    section,
    diCommonTerminal: defaultsToDICommon(name),
    doCommonTerminal: name === 'LAU',
    layout: 'auto',
    analog: {},
  };
}

export function migrateSignalCommonTerminal(name: string, enabled: boolean) {
  if (name.trim().toUpperCase() === 'EMO') return { diCommonTerminal: false, doCommonTerminal: false };
  if (['VDB', 'VDP', 'VMB', 'LAU'].includes(name)) {
    const { diCommonTerminal, doCommonTerminal } = defaultSignalCableOptions(name);
    return { diCommonTerminal, doCommonTerminal };
  }
  return { diCommonTerminal: enabled, doCommonTerminal: enabled };
}

export function replaceSignalSection(options: Record<string, SignalCableOptions>, previous: number, next: number) {
  return Object.fromEntries(Object.entries(options).map(([name, option]) => [name, {
    ...option,
    section: option.section === previous ? next : option.section,
    usedCable: option.usedCable?.map(segment =>
      segment.section === previous ? { ...segment, section: next } : segment),
  }]));
}

export function applySignalPreset(device: DeviceTypeConfig, preset: PresetPointConfig): DeviceTypeConfig {
  return applyDevicePreset(device, preset);
}

export function calculateSignalCable(device: DeviceTypeConfig, options: SignalCableOptions) {
  options = normalizeSignalCableOptions(device.name, options);
  const sourceName = 'DEVICE';
  const points = generateDevicePoints(sourceName, device);
  const di = points.filter(point => point.ioType === 'DI').length;
  const outputs = points.filter(point => point.ioType === 'DO');
  const output = outputs.length;
  const vmpOnlyPT = device.name === 'VMP' && device.onlyPT === true;
  const fixedSignal = signalOnlyAI.has(device.name) || (device.name === 'VMP' && !vmpOnlyPT);
  const analogInputs = points.filter(point => point.ioType === 'AI').map(point => {
    const suffix = point.tagName.slice(sourceName.length + 1);
    const selected = options.analog[suffix];
    const mode: AnalogWiring = fixedSignal ? 'signal' : vmpOnlyPT ? 'powered'
      : selected === 'loop' || selected === 'powered' ? selected : 'four-wire';
    return { suffix, mode };
  });
  const analogOutputs = points.filter(point => point.ioType === 'AO').length;
  const groupCores = (count: number, common: boolean) => common && count > 1 ? count + 1 : count * 2;
  // A green lamp wired to the yellow relay's NC contact needs a core of its own.
  const relayGreen = outputs.some(point => point.tagName === `${sourceName}_Y`)
    && !outputs.some(point => point.tagName === `${sourceName}_G`);
  const outputCores = device.name === 'LAU' && output
    ? output + 1 + Number(relayGreen) : groupCores(output, options.doCommonTerminal);
  const digital = groupCores(di, options.diCommonTerminal) + outputCores + (device.name === 'SEI' ? 2 : 0);
  const ai = analogInputs.reduce((total, point) => total + ANALOG_WIRING[point.mode].cores, 0);
  const aoCores = analogOutputs * 2;
  const minimum = digital + ai + aoCores;
  const split = device.name === 'SEI' || options.layout === 'split' || (options.layout === 'auto'
    && isValveSignalDevice(device.name));
  const shieldedCores = analogInputs.reduce((total, point) => {
    const splitSupply = !vmpOnlyPT && (point.mode === 'powered' || point.mode === 'four-wire')
      && (digital > 0 || options.usedCable?.some(segment => segment.type === 'KVVR'));
    return total + (splitSupply ? 2 : ANALOG_WIRING[point.mode].cores);
  }, aoCores);
  const splitUnshielded = minimum - shieldedCores;
  const segment = (shield: boolean, cores: number): SignalCableSegment => ({
    type: shield ? 'KVVRP' : 'KVVR', cores, section: options.section,
  });
  const wireType = split && shieldedCores > 0 && splitUnshielded > 0
    ? formatSignalCable([segment(false, splitUnshielded), segment(true, shieldedCores)])
    : minimum > 0 ? formatSignalCable([segment(ai + aoCores > 0, minimum)]) : '';
  let cableError = vmpOnlyPT && points.length > 0 && (analogInputs.length !== 1 || points.length !== 1)
    ? 'VMP 仅 PT 模式需要配置一个 AI 点。' : '';
  if (!cableError && options.usedCable) {
    let ordinary = 0;
    let shielded = 0;
    for (const cable of options.usedCable) {
      if (cable.type === 'KVVRP') shielded += cable.cores;
      else ordinary += cable.cores;
    }
    if (vmpOnlyPT && !options.usedCable.some(segment => segment.type === 'KVVRP' && segment.cores >= 3)) {
      cableError = 'VMP 仅 PT 模式需要同一根 KVVRP 提供三芯。';
    } else if (device.name === 'SEI' && ordinary < 2) {
      cableError = 'SEI 的 24V 与 0V 需要至少两芯 KVVR。';
    } else if (shielded < shieldedCores) {
      cableError = `屏蔽芯数不足：已填 ${shielded}，至少需要 ${shieldedCores} 芯 KVVRP。`;
    } else {
      const remaining = ordinary + (shielded - shieldedCores);
      if (remaining < splitUnshielded) {
        cableError = `芯数不足：分配屏蔽信号后还可用 ${remaining} 芯，其余接线需要 ${splitUnshielded} 芯。`;
      }
    }
  }
  return { di, do: output, ai: analogInputs.length, ao: analogOutputs, analogInputs, minimum, wireType, cableError, vmpOnlyPT };
}
