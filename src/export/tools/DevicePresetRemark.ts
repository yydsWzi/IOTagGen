import type { DeviceTypeConfig, PresetPointConfig } from '../../types';

const presetKey = (name: string) => name.normalize('NFKC').replace(/\s+/g, '').toUpperCase();

export function resolveDevicePresetRemark(device: DeviceTypeConfig, remarks: readonly string[], deviceTypes: readonly DeviceTypeConfig[]) {
  const selected = new Set<PresetPointConfig>();
  for (const remark of remarks) {
    for (const token of remark.split(/[、，,；;\r\n]+/)) {
      const explicit = token.trim().match(/^预设\s*[:：=＝]\s*(.*)$/);
      const key = presetKey(explicit ? explicit[1] : token);
      const preset = device.presetConfigs.find(item => presetKey(item.name) === key);
      if (preset) {
        selected.add(preset);
      } else if (explicit || (key && deviceTypes.some(type => type.presetConfigs.some(item => presetKey(item.name) === key)))) {
        throw new Error('设备类型「' + device.name + '」不支持预设「' + (explicit?.[1] ?? token.trim()) + '」');
      }
    }
  }
  if (selected.size > 1) throw new Error('同一设备只能选择一个预设，当前填写了 ' + [...selected].map(item => item.name).join('、'));
  return [...selected][0];
}

export function applyDevicePreset(device: DeviceTypeConfig, preset: PresetPointConfig): DeviceTypeConfig {
  return {
    ...device,
    diPoints: preset.diPoints,
    doPoints: preset.doPoints,
    aiPoints: preset.aiPoints,
    aoPoints: preset.aoPoints,
    selectedPresetName: preset.name,
    currentConfigType: preset.configType ?? device.currentConfigType,
    onlyPT: false,
    customPoints: undefined,
    pointOrder: device.selectedPresetName && device.selectedPresetName !== preset.name ? undefined : device.pointOrder,
  };
}
