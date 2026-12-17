import React, { useEffect, useRef, useState } from 'react';
import { Download, Plus, RotateCcw, Settings, Trash2, Upload, X } from 'lucide-react';
import { PRESET_DEVICE_TYPES, resolveSignalDeviceAlias } from '../types';
import { useConfigStore } from '../store/configStore';
import { findMatchingDeviceType, normalizeDeviceTypeName } from '../export/tools/DeviceInfoImporter';
import {
  ANALOG_WIRING, applySignalPreset, calculateSignalCable, DEFAULT_SIGNAL_SECTION,
  defaultSignalCableOptions, formatSignalCable, isSignalCableSection, migrateSignalCommonTerminal, normalizeSignalCableOptions, parseSignalCable, replaceSignalSection,
  SIGNAL_CABLE_FORMAT,
} from '../export/tools/SignalCableSizing';
import type { SignalCableOptions, SignalCableSegment } from '../export/tools/SignalCableSizing';

const STORAGE_KEY = 'signalCableSizingConfig';
const inputClass = 'rounded border border-gray-600 bg-gray-700 px-2 py-1 text-sm text-white';
const buttonClass = 'inline-flex items-center gap-1 rounded bg-gray-700 px-2 py-1 text-xs text-gray-200 hover:bg-gray-600';
const dialogClass = 'max-h-[85vh] w-11/12 max-w-xl space-y-3 overflow-auto rounded-lg border border-gray-700 bg-gray-800 p-4 text-sm text-gray-300';

export interface WiringSettings {
  section: number;
  doConnection: DoConnectionSettings;
  options: Record<string, SignalCableOptions>;
  customNames: string[];
}

const CONTACTS = ['COM', 'NO', 'NC'] as const;
type RelayContacts = Record<(typeof CONTACTS)[number], string>;
interface DoConnectionSettings {
  mode: 'terminal-strip' | 'relay-base';
  groupCount: 1 | 2;
  groups: [RelayContacts, RelayContacts];
  presetVersion: 1;
}
const defaultDoConnection = (): DoConnectionSettings => ({
  mode: 'terminal-strip',
  groupCount: 2,
  groups: [{ COM: '3', NC: '2', NO: '4' }, { COM: '6', NC: '7', NO: '5' }],
  presetVersion: 1,
});
const emptySettings = (): WiringSettings => ({
  section: DEFAULT_SIGNAL_SECTION, doConnection: defaultDoConnection(), options: {}, customNames: [],
});
const validSection = isSignalCableSection;
const hasOwn = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

function readDoConnection(value: unknown): DoConnectionSettings {
  if (value === undefined) return defaultDoConnection();
  const data = value as DoConnectionSettings;
  if (!data || !['terminal-strip', 'relay-base'].includes(data.mode) || ![1, 2].includes(data.groupCount)
    || !Array.isArray(data.groups) || data.groups.length !== 2
    || data.groups.some(group => !group || CONTACTS.some(contact => typeof group[contact] !== 'string'))) {
    throw new Error('全局 DO 接线配置格式不正确');
  }
  const [first, second] = data.groups;
  const trimContacts = (group: RelayContacts): RelayContacts => ({
    COM: group.COM.trim(), NO: group.NO.trim(), NC: group.NC.trim(),
  });
  const groups: DoConnectionSettings['groups'] = [trimContacts(first), trimContacts(second)];
  // The original preset shipped with both groups blank.
  if (data.presetVersion === undefined && groups.every(group => CONTACTS.every(contact => group[contact] === ''))) {
    return { ...defaultDoConnection(), mode: data.mode };
  }
  return {
    mode: data.mode,
    groupCount: data.groupCount,
    groups,
    presetVersion: 1,
  };
}

function readSettings(raw: string): WiringSettings {
  const data = JSON.parse(raw);
  if (Array.isArray(data)) {
    // Legacy files stored labels and one shared setting.
    const options = data.map(item => {
      if (typeof item?.name !== 'string' || !item.name.trim() || typeof item.hasCommonTerminal !== 'boolean') {
        throw new Error('旧接线配置格式不正确');
      }
      return [item.name, { ...defaultSignalCableOptions(item.name), ...migrateSignalCommonTerminal(item.name, item.hasCommonTerminal) }] as const;
    });
    return { ...emptySettings(), options: Object.fromEntries(options), customNames: data.filter(item => item.isCustom).map(item => item.name) };
  }
  if (!data || !validSection(data.section) || !data.options || typeof data.options !== 'object' || Array.isArray(data.options)
    || !Array.isArray(data.customNames) || data.customNames.some((name: unknown) => typeof name !== 'string' || !name.trim())) {
    throw new Error('接线配置格式不正确');
  }
  const options = Object.entries<SignalCableOptions & { hasCommonTerminal?: boolean }>(data.options).map(([name, entry]) => {
    if (!entry || !validSection(entry.section)
      || !['auto', 'single', 'split'].includes(entry.layout) || !entry.analog || typeof entry.analog !== 'object'
      || [entry.useDetectorPanel, entry.separateCrackerPower].some(value => value !== undefined && typeof value !== 'boolean')
      || Array.isArray(entry.analog) || Object.values(entry.analog).some(mode => typeof mode !== 'string' || !hasOwn(ANALOG_WIRING, mode))) {
      throw new Error('设备接线参数格式不正确');
    }
    if (entry.usedCable !== undefined && (!Array.isArray(entry.usedCable) || !entry.usedCable.length
      || entry.usedCable.some(cable => !cable || !['KVVR', 'KVVRP'].includes(cable.type)
        || !Number.isSafeInteger(cable.cores) || cable.cores < 1 || !validSection(cable.section))
      || !Number.isSafeInteger(entry.usedCable.reduce((total, cable) => total + cable.cores, 0)))) {
      throw new Error(`使用线型格式不正确，请输入 ${SIGNAL_CABLE_FORMAT}。`);
    }
    const { hasCommonTerminal, ...current } = entry;
    if (typeof current.diCommonTerminal === 'boolean' && typeof current.doCommonTerminal === 'boolean') {
      return [name, normalizeSignalCableOptions(name, current)] as const;
    }
    if (typeof hasCommonTerminal === 'boolean') {
      return [name, normalizeSignalCableOptions(name, { ...current, ...migrateSignalCommonTerminal(name, hasCommonTerminal) })] as const;
    }
    throw new Error('公共端配置格式不正确');
  });
  return {
    section: data.section, doConnection: readDoConnection(data.doConnection),
    customNames: data.customNames, options: Object.fromEntries(options),
  };
}

function UsedCableInput({ name, cable, suggested, capacityError, onChange }: {
  name: string;
  cable?: SignalCableSegment[];
  suggested: string;
  capacityError: string;
  onChange: (cable: SignalCableSegment[] | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [formatError, setFormatError] = useState(false);
  const error = formatError ? `格式示例：${SIGNAL_CABLE_FORMAT}。` : capacityError;
  const errorId = React.useId();
  const value = draft ?? (cable ? formatSignalCable(cable) : suggested);
  const commit = () => {
    if (draft === null) return;
    const parsed = draft === '' ? undefined : parseSignalCable(draft);
    if (parsed === null) {
      setFormatError(true);
      return;
    }
    onChange(parsed);
    setDraft(null);
    setFormatError(false);
  };
  return (
    <>
      <input aria-label={`${name} 使用线型`} aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
        data-invalid-signal-cable={formatError || undefined}
        className={`w-full min-w-[17rem] rounded border bg-gray-700 px-2 py-1 text-xs ${error ? 'border-red-500 text-red-200' : 'border-gray-600 text-white'}`}
        title={value || undefined} value={value}
        onChange={event => { setDraft(event.target.value); setFormatError(false); }}
        onBlur={commit} onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(null);
            setFormatError(false);
          }
        }} />
      {error && <p id={errorId} role="alert" className="mt-1 text-red-300">{error}</p>}
    </>
  );
}

function RelayContactDiagram({ contacts, group, onChange }: {
  contacts: RelayContacts;
  group: number;
  onChange: (contact: keyof RelayContacts, value: string) => void;
}) {
  const terminals = [
    { contact: 'NC', position: 'left-1/4 top-0' },
    { contact: 'NO', position: 'left-3/4 top-0' },
    { contact: 'COM', position: 'bottom-0 left-1/2 flex-col-reverse' },
  ] as const;
  return (
    <div role="group" aria-label={`第 ${group} 组触点，未励磁时 COM 接通 NC，NO 断开`}
      className="relative h-40 w-32 shrink-0 text-gray-200">
      <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
        <span className="absolute left-8 top-[42px] h-5 w-4 border-b-2 border-l-2 border-current" />
        <span className="absolute left-24 top-[42px] h-5 w-0.5 bg-current" />
        <span className="absolute left-[47px] top-[60px] h-0.5 w-[39px] origin-left rotate-[65deg] bg-current" />
        <span className="absolute left-16 top-[95px] h-[23px] w-0.5 bg-current" />
      </div>
      {terminals.map(({ contact, position }) => (
        <div key={contact} className={`absolute ${position} flex -translate-x-1/2 flex-col items-center gap-0.5 font-mono text-xs`}>
          <span className="text-gray-400">{contact}</span>
          <input aria-label={`第 ${group} 组 ${contact} 编号`} value={contacts[contact]}
            className={`${inputClass} h-6 w-11 px-1 py-0 text-center`}
            onChange={event => onChange(contact, event.target.value)} />
        </div>
      ))}
    </div>
  );
}

export const WiringDeviceConfigPanel: React.FC<{
  importedTypes: string[];
  onSettingsChange: (settings: WiringSettings) => void;
}> = ({ importedTypes, onSettingsChange }) => {
  const storeDevices = useConfigStore(state => state.deviceTypes);
  const [settings, setSettings] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? readSettings(saved) : emptySettings();
    } catch {
      return emptySettings();
    }
  });
  const [globalDraft, setGlobalDraft] = useState(String(settings.section));
  const [newName, setNewName] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [deviceDraft, setDeviceDraft] = useState('');
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const doDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    onSettingsChange(settings);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      setError('无法保存到本地，请导出接线配置。');
    }
  }, [settings, onSettingsChange]);

  const deviceTypes = storeDevices.filter(device => normalizeDeviceTypeName(device.name) !== 'panel');
  const resolveType = (name: string) => (resolveSignalDeviceAlias(name) === name
    ? storeDevices.find(device => device.name === name) : undefined)
    ?? findMatchingDeviceType(storeDevices, name);
  const devices = new Map<string, string>();
  for (const name of [...deviceTypes.map(device => device.name), ...settings.customNames, ...importedTypes]) {
    const canonicalName = resolveType(name)?.name ?? name.trim();
    const key = normalizeDeviceTypeName(canonicalName);
    if (key && key !== 'panel' && !devices.has(key)) devices.set(key, canonicalName);
  }
  const optionsKey = (name: string, options: WiringSettings['options']) =>
    hasOwn(options, name) ? name : Object.keys(options).find(key =>
      normalizeDeviceTypeName(resolveType(key)?.name ?? key) === normalizeDeviceTypeName(name),
    ) ?? name;
  const getOptions = (name: string) => {
    const key = optionsKey(name, settings.options);
    return (hasOwn(settings.options, key) ? settings.options[key] : undefined)
      ?? defaultSignalCableOptions(name, settings.section);
  };
  const selectedName = selected ? devices.get(normalizeDeviceTypeName(resolveType(selected)?.name ?? selected)) : undefined;
  const selectedDevice = deviceTypes.find(device => device.name === selectedName);
  const selectedOptions = selectedName ? getOptions(selectedName) : undefined;
  const selectedSizing = selectedDevice && selectedOptions ? calculateSignalCable(selectedDevice, selectedOptions) : undefined;
  const { doConnection } = settings;
  const activeContacts = doConnection.groups.slice(0, doConnection.groupCount)
    .flatMap(group => CONTACTS.map(contact => group[contact].trim()));
  const filledContacts = activeContacts.filter(Boolean);
  const relayError = filledContacts.length < activeContacts.length ? '请填写启用触点组的 COM、NO 和 NC 编号。'
    : new Set(filledContacts.map(value => value.toUpperCase())).size < filledContacts.length ? '同一底座的触点编号不能重复。' : '';

  const updateDoConnection = (changes: Partial<DoConnectionSettings>) => {
    setSettings(previous => ({ ...previous, doConnection: { ...previous.doConnection, ...changes } }));
  };

  const updateRelayContact = (index: number, contact: (typeof CONTACTS)[number], value: string) => {
    setSettings(previous => {
      const groups: DoConnectionSettings['groups'] = [...previous.doConnection.groups];
      groups[index] = { ...groups[index], [contact]: value.trim() };
      return { ...previous, doConnection: { ...previous.doConnection, groups } };
    });
  };

  const updateOptions = (name: string, changes: Partial<SignalCableOptions>) => {
    setSettings(previous => {
      const key = optionsKey(name, previous.options);
      return {
        ...previous,
        options: {
          ...previous.options,
          [key]: {
            ...defaultSignalCableOptions(name, previous.section),
            ...(hasOwn(previous.options, key) ? previous.options[key] : undefined),
            ...changes,
          },
        },
      };
    });
  };

  const applySection = () => {
    const section = Number(globalDraft);
    if (!validSection(section)) {
      setError('请输入大于 0 的全局线径。');
      return;
    }
    setSettings(previous => ({
      ...previous,
      section,
      options: replaceSignalSection(previous.options, previous.section, section),
    }));
    setGlobalDraft(String(section));
    setError('');
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const imported = readSettings(await file.text());
      setSettings(imported);
      setGlobalDraft(String(imported.section));
      setSelected(null);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '无法读取接线配置');
    }
  };

  const handleExport = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `wiring-config-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleAdd = () => {
    const name = newName.trim();
    if (!name) return;
    if (resolveType(name) || devices.has(normalizeDeviceTypeName(name)) || normalizeDeviceTypeName(name) === 'panel') {
      setError(`设备类型「${name}」已存在。`);
      return;
    }
    setSettings(previous => ({ ...previous, customNames: [...previous.customNames, name] }));
    setNewName('');
    setError('');
  };

  return (
    <section className="space-y-3 rounded-lg bg-gray-800 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-white">设备接线配置</h3>
        <div className="flex gap-1">
          <button className={buttonClass} onClick={handleExport}><Download size={13} />导出</button>
          <button className={buttonClass} onClick={() => fileInput.current?.click()}><Upload size={13} />导入</button>
          <button className={buttonClass} onClick={() => {
            setSettings(emptySettings());
            setGlobalDraft(String(DEFAULT_SIGNAL_SECTION));
            setSelected(null);
            setError('');
          }}><RotateCcw size={13} />重置</button>
        </div>
      </div>
      <input type="file" accept=".json" className="hidden" ref={fileInput} onChange={handleImport} />
      {error && <p role="alert" className="rounded bg-red-900/50 p-2 text-xs text-red-300">{error}</p>}
      <form className="flex flex-wrap items-center gap-2 text-sm text-gray-300" onSubmit={event => { event.preventDefault(); applySection(); }}>
        <label htmlFor="global-signal-section">全局线径</label>
        <input id="global-signal-section" type="number" step="any" min="0.01" value={globalDraft}
          onChange={event => setGlobalDraft(event.target.value)} className={`${inputClass} w-20`} />
        <span>mm²</span>
        <button className={buttonClass}>替换原全局线径</button>
        <button type="button" className={`${buttonClass} w-52 max-w-full justify-between`}
          aria-haspopup="dialog" onClick={() => doDialog.current?.showModal()}>
          <span>DO 接线设置</span>
          <span className="truncate text-gray-400">
            {doConnection.mode === 'terminal-strip' ? '外引端子排' : `继电器底座 · ${doConnection.groupCount === 1 ? '单组' : '双组'}`}
          </span>
          <Settings size={13} className="shrink-0" />
        </button>
      </form>
      <dialog ref={doDialog} aria-labelledby="do-connection-title"
        className={`${dialogClass} fixed left-1/2 top-1/2 !m-0 -translate-x-1/2 -translate-y-1/2 backdrop:bg-black/50`}>
        <div className="flex items-center justify-between gap-2">
          <h4 id="do-connection-title" className="font-bold text-white">全局 DO 接线设置</h4>
          <button type="button" className={buttonClass} aria-label="关闭 DO 接线设置"
            onClick={() => doDialog.current?.close()}><X size={16} /></button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <label className="inline-flex items-center gap-2">
            <input type="radio" name="signal-do-connection" checked={doConnection.mode === 'terminal-strip'}
              onChange={() => updateDoConnection({ mode: 'terminal-strip' })} />
            外引端子排
          </label>
          <label className="inline-flex items-center gap-2">
            <input type="radio" name="signal-do-connection" checked={doConnection.mode === 'relay-base'}
              onChange={() => updateDoConnection({ mode: 'relay-base' })} />
            直接接继电器底座
          </label>
        </div>
        {doConnection.mode === 'terminal-strip' ? (
          <p className="text-xs text-gray-400">从 IO-List H 列读取端子基号，生成正、负端地址。</p>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <span id="relay-group-count-label">继电器底座触点组数</span>
              <select aria-labelledby="relay-group-count-label" className={inputClass} value={doConnection.groupCount} onChange={event =>
                updateDoConnection({ groupCount: event.target.value === '2' ? 2 : 1 })}>
                <option value="1">单组</option>
                <option value="2">双组</option>
              </select>
            </div>
            <p className="text-xs text-gray-400">线圈未励磁 · 点击图中触点编号编辑</p>
            <div className="overflow-x-auto rounded border border-gray-700 bg-gray-900/40 p-3">
              <div className="mx-auto w-max">
                <div className="relative flex items-start gap-2">
                  <span aria-hidden="true" className="pointer-events-none absolute left-[56px] right-20 top-[81px] border-t border-dashed border-gray-500" />
                  {doConnection.groups.slice(0, doConnection.groupCount).map((group, index) => (
                    <RelayContactDiagram key={index} group={index + 1} contacts={group}
                      onChange={(contact, value) => updateRelayContact(index, contact, value)} />
                  ))}
                  <div role="img" aria-label="示例线圈端子，上 8，下 1" className="relative h-40 w-24 shrink-0 text-gray-300">
                    <span className="absolute left-1/2 top-[18px] -translate-x-1/2 font-mono text-xs">8</span>
                    <span aria-hidden="true" className="absolute left-1/2 top-9 h-[30px] w-0.5 bg-current" />
                    <span aria-hidden="true" className="absolute left-4 top-[65px] h-8 w-16 overflow-hidden border-2 border-current">
                      <span className="absolute left-1 top-0 h-0.5 w-[62px] origin-left rotate-[26deg] bg-current" />
                    </span>
                    <span aria-hidden="true" className="absolute left-1/2 top-24 h-[28px] w-0.5 bg-current" />
                    <span className="absolute bottom-[17px] left-1/2 -translate-x-1/2 font-mono text-xs">1</span>
                  </div>
                </div>
              </div>
            </div>
            {relayError && <p role="status" className="text-xs text-amber-300">{relayError}</p>}
            <p className="text-xs text-gray-400">IO-List K 列提供底座地址，M 列 Feature 决定接 NO 或 NC。</p>
          </>
        )}
      </dialog>
      <div className="flex gap-2">
        <input value={newName} onChange={event => setNewName(event.target.value)} onKeyDown={event => event.key === 'Enter' && handleAdd()}
          aria-label="自定义设备类型名称" placeholder="自定义设备类型名称" className={`${inputClass} min-w-0 flex-1`} />
        <button className={buttonClass} onClick={handleAdd} disabled={!newName.trim()}><Plus size={13} />添加</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-center text-xs text-gray-300">
          <thead className="bg-gray-700">
            <tr>{['设备类型', '使用线型', '最小需求芯数', 'DI 公共端', 'DO 公共端', '预设配置', '操作'].map(title =>
              <th key={title} className={`whitespace-nowrap px-2 py-1.5 ${title === '使用线型' ? 'w-full' : ''}`}>{title}</th>)}</tr>
          </thead>
          <tbody>
            {[...devices.values()].map(name => {
              const device = deviceTypes.find(item => item.name === name);
              const options = getOptions(name);
              const sizing = device && calculateSignalCable(device, options);
              const preset = device?.onlyPT ? '仅 PT' : device?.selectedPresetName
                ?? device?.presetConfigs.find(item => item.configType === device.currentConfigType
                  || (item.diPoints === device.diPoints && item.doPoints === device.doPoints
                    && item.aiPoints === device.aiPoints && item.aoPoints === device.aoPoints))?.name;
              return <tr key={name} className="border-b border-gray-700">
                <th scope="row" className="px-2 py-1 font-medium text-white" title={device?.description}>
                  <span className={device?.isCustom ? 'text-orange-400' : undefined}>{name}</span>
                </th>
                <td className="px-2 py-1 text-left">
                  {sizing?.minimum > 0 || options.usedCable ? (
                    <UsedCableInput name={name} cable={options.usedCable} suggested={sizing?.wireType ?? ''}
                      capacityError={sizing?.cableError ?? ''} onChange={usedCable => updateOptions(name, { usedCable })} />
                  ) : !device ? '待配置设备类型' : device.isCustom ? '待配置点位' : '无需信号线'}
                </td>
                <td className={`px-2 py-1 tabular-nums ${sizing?.cableError ? 'text-red-300' : ''}`}>
                  {sizing && (sizing.minimum > 0 || !device?.isCustom) ? sizing.minimum : '—'}
                </td>
                <td className="px-2 py-1">{options.diCommonTerminal ? '启用' : '关闭'}</td>
                <td className="px-2 py-1">{options.doCommonTerminal ? (name === 'LAU' ? '24V' : '启用') : '关闭'}</td>
                <td className="px-2 py-1">{preset ?? '—'}</td>
                <td className="px-2 py-1">
                  <div className="flex justify-center gap-1">
                    <button className={buttonClass} aria-label={`配置 ${name}`} onClick={() => {
                      setSelected(name);
                      setDeviceDraft(String(options.section));
                    }}><Settings size={13} /></button>
                    {!device && settings.customNames.some(item => normalizeDeviceTypeName(item) === normalizeDeviceTypeName(name)) && <button className={buttonClass} aria-label={`删除 ${name}`}
                      onClick={() => setSettings(previous => ({
                        ...previous,
                        options: Object.fromEntries(Object.entries(previous.options).filter(([key]) => normalizeDeviceTypeName(key) !== normalizeDeviceTypeName(name))),
                        customNames: previous.customNames.filter(item => normalizeDeviceTypeName(item) !== normalizeDeviceTypeName(name)),
                      }))}><Trash2 size={13} /></button>}
                  </div>
                </td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>
      {selectedName && selectedOptions && (
        <div className="fixed inset-0 z-50 !m-0 flex items-center justify-center bg-black/50" onClick={() => setSelected(null)}>
          <section role="dialog" aria-modal="true" aria-label={`${selectedName} 接线配置`}
            className={dialogClass}
            onClick={event => event.stopPropagation()}>
            <div className="flex justify-between">
              <h4 className="font-bold text-white">{selectedName} 接线配置</h4>
              <button className={buttonClass} aria-label="关闭" onClick={() => setSelected(null)}><X size={16} /></button>
            </div>
            <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
              event.preventDefault();
              const section = Number(deviceDraft);
              if (validSection(section)) updateOptions(selectedName, {
                section,
                usedCable: selectedOptions.usedCable?.map(cable =>
                  cable.section === selectedOptions.section ? { ...cable, section } : cable),
              });
            }}>
              <label htmlFor="device-signal-section">设备线径</label>
              <input id="device-signal-section" type="number" step="any" min="0.01" required value={deviceDraft}
                onChange={event => setDeviceDraft(event.target.value)} className={`${inputClass} w-20`} />
              <span>mm²</span><button className={buttonClass}>应用</button>
              <span className="text-xs text-gray-400">当前 {selectedOptions.section} mm²</span>
            </form>
            <label className="flex w-fit items-center gap-2">
              <input type="checkbox" disabled={selectedName === 'EMO'} checked={selectedName !== 'EMO' && selectedOptions.diCommonTerminal}
                onChange={event => updateOptions(selectedName, { diCommonTerminal: event.target.checked })} />
              DI 使用公共端
            </label>
            <label className="flex w-fit items-center gap-2">
              <input type="checkbox" disabled={selectedName === 'EMO'} checked={selectedName !== 'EMO' && selectedOptions.doCommonTerminal}
                onChange={event => updateOptions(selectedName, { doCommonTerminal: event.target.checked })} />
              {selectedName === 'LAU' ? 'DO 共用一根 24V 公共线' : 'DO 使用公共端'}
            </label>
            <div className="flex items-center gap-2">
              <span id="signal-cable-layout-label">电缆方案</span>
              <select aria-labelledby="signal-cable-layout-label" className={inputClass} value={selectedOptions.layout} onChange={event =>
                updateOptions(selectedName, { layout: event.target.value as SignalCableOptions['layout'] })}>
                <option value="auto">按设备类型</option>
                <option value="single">单根</option>
                <option value="split">数字量与模拟量分缆</option>
              </select>
            </div>
            {selectedName === 'DET' && (
              <div className="space-y-2">
                <label className="flex w-fit items-center gap-2">
                  <input type="checkbox" checked={selectedOptions.useDetectorPanel ?? false}
                    onChange={event => updateOptions(selectedName, { useDetectorPanel: event.target.checked })} />
                  使用侦测器面板详细表
                </label>
                <label className="flex w-fit items-center gap-2">
                  <input type="checkbox" checked={selectedOptions.separateCrackerPower ?? false}
                    onChange={event => updateOptions(selectedName, { separateCrackerPower: event.target.checked })} />
                  热裂解单独供电
                </label>
                {selectedOptions.useDetectorPanel &&
                  <p className="text-xs text-gray-400">请在信号拉线表页面导入侦测器面板详细表。</p>}
                {selectedOptions.separateCrackerPower && !selectedOptions.useDetectorPanel &&
                  <p className="text-xs text-gray-400">面板表可选。也可在 IO-List 的 Remark 列填写「带裂解器」。</p>}
              </div>
            )}
            {selectedSizing?.analogInputs.map(({ suffix, mode }, index) => (
              mode === 'signal' || selectedSizing.vmpOnlyPT ? (
                <p key={`${suffix}-${index}`}>AI {suffix}
                  {selectedSizing.vmpOnlyPT ? ' 固定使用三芯屏蔽线（24V / + / −）' : ' 固定使用两芯屏蔽线（+ / −）'}
                  {selectedName === 'SEI' && '，设备由 X10 / X11 独立供电'}
                </p>
              ) : <div key={`${suffix}-${index}`} className="space-y-2">
                {(['four-wire', 'loop'] as const).map(choice => (
                  <label key={choice} className="flex w-fit items-center gap-2">
                    <input type="checkbox" checked={mode === choice} onChange={event => updateOptions(selectedName, {
                      analog: { ...selectedOptions.analog, [suffix]: event.target.checked ? choice : 'powered' },
                    })} />
                    AI {suffix} {ANALOG_WIRING[choice].label}
                  </label>
                ))}
              </div>
            ))}
            <p>{selectedSizing?.wireType ? `按当前配置计算：${selectedSizing.wireType}`
              : !selectedDevice || selectedDevice.isCustom ? '请在 IO 详情表的设备类型配置中补充实际点位。' : '无需信号线。'}</p>
            {selectedSizing?.cableError && <p role="status" className="text-red-300">{selectedSizing.cableError}</p>}
            {selectedDevice?.presetConfigs.map(preset => {
              const presetDevice = PRESET_DEVICE_TYPES.find(device => device.name === selectedDevice.name);
              const sizing = calculateSignalCable(applySignalPreset(presetDevice ?? selectedDevice, preset), selectedOptions);
              return <div key={preset.name} className="flex flex-wrap justify-between gap-2 border-t border-gray-700 pt-2">
                <span>{preset.name}（默认点位）</span><span>{sizing.wireType || '无需信号线'} · {sizing.minimum} 芯</span>
              </div>;
            })}
          </section>
        </div>
      )}
    </section>
  );
};
