import type { ImportedIODetail } from './IODetailParser';
import type { WiringSettings } from '../../components/WiringDeviceConfig';
import type { DeviceTypeConfig } from '../../types';
import { normalizeCabinetName } from '../template/WorkbookTemplateContract';
import { DeviceInfoImporter, findMatchingDeviceType, hasExpansionValveRemark, normalizeDeviceTypeName, parseValveCountRemark } from './DeviceInfoImporter';
import { generateDevicePoints } from './TagNameGenerator';
import { applyDevicePreset, resolveDevicePresetRemark } from './DevicePresetRemark';
import { detectorCrackerId, detectorPanelKey, type DetectorPanelTable } from './DetectorPanelTable';
import {
  calculateSignalCable, defaultSignalCableOptions, formatSignalCable, normalizeSignalCableOptions, parseSignalCable,
  type SignalCableOptions, type SignalCableSegment,
} from './SignalCableSizing';

interface Core {
  key: string;
  suffix: string;
  sourceTag?: string;
  label: string;
  terminal: string;
  terminalKind?: ImportedIODetail['ioType'];
  shielded: boolean;
  bridgeTerminal?: string;
  blank?: boolean;
  ordinaryOnly?: boolean;
  supplyFeed?: string;
}

export interface SignalCableDevice {
  id: string;
  type: string;
  presetName?: string;
  remarkKey?: string;
  cabinet: string;
  prefix: string;
  cable: string;
  segments: NonNullable<ReturnType<typeof parseSignalCable>>;
  cores: Array<Core & { number: number | ''; segment: number }>;
  panelDestination?: string;
}

const nameKey = (value: string) => value.trim().replace(/\s+/g, '').replace(/-/g, '_').toUpperCase();
const source = (point: ImportedIODetail) => `${point.sheetName} 第 ${point.row} 行`;
const typeKey = (type: string, suffix: string) => `${type}:${nameKey(suffix)}`;

export interface RemarkCableGroup {
  key: string;
  remark: string;
  ids: string[];
  effective: DeviceTypeConfig;
  inherited: SignalCableOptions;
  original: ReturnType<typeof calculateSignalCable>;
  sizing: ReturnType<typeof calculateSignalCable>;
}

export type RemarkCables = ReadonlyMap<string, SignalCableSegment[]>;

function getExpectedPoints(id: string, definition: DeviceTypeConfig, group: ImportedIODetail[], basePoints: ReturnType<typeof generateDevicePoints>) {
  if (!DeviceInfoImporter.isValveDeviceType(definition.name)) return [...basePoints];

  const counts = group.map(point => parseValveCountRemark(point.remark)).filter(count => count !== null);
  const valveCount = counts[0];
  if (valveCount && counts.some(count => count.inputValves !== valveCount.inputValves || count.outputValves !== valveCount.outputValves)) {
    throw new Error('同一设备的 T 列 Remark 填写了不同的阀门数量，请逐台核对。');
  }
  const expected = generateDevicePoints(id, valveCount ? {
    ...definition, inputValves: valveCount.inputValves, outputValves: valveCount.outputValves,
  } : definition);

  const marked = group.filter(point => hasExpansionValveRemark(point.remark));
  if (!marked.length) return expected;
  if (definition.name !== 'VMB') throw new Error('「带扩充口气动阀」备注仅适用于 VMB。');

  const prefix = nameKey(id);
  const expansionSuffix = (point: ImportedIODetail) => {
    const tag = nameKey(point.tagName);
    const suffix = tag.startsWith(prefix) ? tag.slice(prefix.length) : '';
    return point.ioType === 'DO' && /^_AEXP\d*(?:_RSD)?$/.test(suffix) ? suffix : '';
  };
  const candidates = group.filter(point => expansionSuffix(point));
  // The IO details exporter may repeat the device remark on every point.
  const expansion = candidates.length === 1 ? candidates : marked.filter(point => expansionSuffix(point));
  const suffixes = new Set(expansion.map(expansionSuffix));
  if (!suffixes.size) suffixes.add('_AEXP');
  for (const suffix of suffixes) {
    const tagName = id + suffix;
    if (!expected.some(point => point.ioType === 'DO' && nameKey(point.tagName) === nameKey(tagName))) {
      expected.push({ tagName, ioType: 'DO', comment: '', isNC: true });
    }
  }
  return expected;
}

export function planSignalCables(
  points: ImportedIODetail[],
  deviceTypes: DeviceTypeConfig[],
  settings: WiringSettings,
  skipped: ReadonlySet<string>,
  detectorPanel?: DetectorPanelTable,
  confirmed?: RemarkCables,
) {
  const remarkGroups = new Map<string, RemarkCableGroup>();
  const groups = new Map<string, ImportedIODetail[]>();
  const issues = new Map<string, Array<{ id: string; sources: string[]; message: string }>>();
  const addIssue = (type: string, id: string, sources: string[], message: string) => {
    const group = issues.get(type) ?? [];
    group.push({ id, sources, message });
    issues.set(type, group);
  };
  const warnings: string[] = [];
  const conflicts: Array<{ key: string; id: string; sources: string[] }> = [];
  const devices: SignalCableDevice[] = [];
  const relayOwners = new Map<string, ImportedIODetail>();
  const supplyCounts = new Map<string, number>();
  const resolve = (type: string) => findMatchingDeviceType(deviceTypes, type);
  const isTestPoint = (point: ImportedIODetail) => resolve(point.equipmentType)?.name === 'TEST';
  for (const point of points) {
    if (nameKey(point.equipmentType) === 'PANEL') continue;
    if (point.cancelled) warnings.push(`${source(point)}：已跳过取消点 ${point.tagName}`);
    const key = nameKey(point.equipmentId);
    if (!key) {
      if (!point.cancelled) addIssue(resolve(point.equipmentType)?.name ?? (point.equipmentType || '未填写设备类型'),
        '', [`${source(point)} ${point.tagName}`], '缺少 Equipment ID。');
      continue;
    }
    const group = groups.get(key);
    if (group) group.push(point);
    else groups.set(key, [point]);
  }
  const cableGroups: Array<{ key: string; points: ImportedIODetail[]; parent?: ImportedIODetail[] }> = [];
  for (const [key, group] of groups) {
    const active = group.filter(point => !point.cancelled);
    if (!active.length) continue;
    const first = active[0];
    const id = first.equipmentId.trim();
    const cabinet = first.cabinetName.replace(/_IO$/i, '');
    const sources = active.map(point => `${source(point)} ${point.tagName}`);
    if (new Set(active.map(point => normalizeCabinetName(point.cabinetName.replace(/_IO$/i, '')))).size > 1) {
      if (skipped.has(key)) warnings.push(`已跳过跨盘柜设备 ${id}：${sources.join('、')}`);
      else conflicts.push({ key, id, sources });
      continue;
    }
    // Keep the device-level cabinet check, then split a LAU's test button into its own cable.
    const testPoints = group.filter(isTestPoint);
    if (testPoints.length && group.some(point => resolve(point.equipmentType)?.name === 'LAU')) {
      cableGroups.push({ key, points: group.filter(point => !isTestPoint(point)) });
      cableGroups.push({ key, points: testPoints, parent: group.filter(point => !isTestPoint(point)) });
    } else {
      cableGroups.push({ key, points: group });
    }
  }
  for (const { key, points: group, parent } of cableGroups) {
    const active = group.filter(point => !point.cancelled);
    if (!active.length) continue;
    const first = active[0];
    const id = first.equipmentId.trim();
    const cabinet = first.cabinetName.replace(/_IO$/i, '');
    const sources = active.map(point => `${source(point)} ${point.tagName}`);
    const main = active.find(point => !isTestPoint(point)) ?? first;
    const definition = resolve(main.equipmentType);
    try {
      const prefix = cabinet.match(/(\d+)$/)?.[1];
      if (!prefix) throw new Error(`盘柜「${cabinet}」缺少末尾数字编号。`);
      if (!definition) throw new Error(`未知设备类型「${main.equipmentType}」，请补充 IO 详情设备类型和接线配置。`);
      const presetOwner = parent ? resolve('LAU') ?? definition : definition;
      const preset = resolveDevicePresetRemark(presetOwner, [...group, ...(parent ?? [])].map(point => point.remark), deviceTypes);
      const config = preset && !parent ? applyDevicePreset(definition, preset) : definition;
      const basePoints = generateDevicePoints(id, config);
      const expected = getExpectedPoints(id, config, group, basePoints);
      const expectedByKey = new Map(expected.map(point => [
        typeKey(point.ioType, point.tagName.slice(id.length)), point.tagName.slice(id.length),
      ]));
      const singlePoint = basePoints.length === 1 && expected.length === 1 && active.length === 1 && expected[0].ioType === first.ioType
        ? expected[0] : undefined;
      const matched = new Set<string>();
      const used = new Set<string>();
      const actual: Array<{ point: ImportedIODetail; suffix: string; sourceTag?: string }> = [];
      for (const point of group) {
        if (!point.cancelled && resolve(point.equipmentType)?.id !== definition.id) {
          throw new Error(`${source(point)}：设备类型「${point.equipmentType}」与 ${definition.name} 不匹配。`);
        }
        const tag = nameKey(point.tagName);
        const suffix = tag === key || tag.startsWith(`${key}_`) ? tag.slice(key.length) : undefined;
        let pointKey = suffix === undefined ? '' : typeKey(point.ioType, suffix);
        const useSourceTag = !point.cancelled && singlePoint && !expectedByKey.has(pointKey);
        if (useSourceTag) pointKey = typeKey(point.ioType, singlePoint.tagName.slice(id.length));
        const configuredSuffix = expectedByKey.get(pointKey);
        if (point.cancelled) {
          if (configuredSuffix !== undefined) matched.add(pointKey);
          continue;
        }
        if (configuredSuffix === undefined) throw new Error(`${source(point)}：点位 ${point.tagName}（${point.ioType}）不符合预设或 T 列 Remark。`);
        if (used.has(pointKey)) throw new Error(`${source(point)}：点位 ${point.tagName}（${point.ioType}）重复。`);
        matched.add(pointKey);
        used.add(pointKey);
        actual.push({ point, suffix: configuredSuffix, sourceTag: useSourceTag ? point.tagName : undefined });
      }
      const missing = [...expectedByKey].filter(([pointKey]) => !matched.has(pointKey)).map(([pointKey]) => pointKey);
      if (missing.length) throw new Error(`缺少预设点位 ${missing.join('、')}，请核对设备配置和 T 列 Remark。`);

      const name = definition.name;
      const savedKey = Object.prototype.hasOwnProperty.call(settings.options, name) ? name
        : Object.keys(settings.options).find(option => normalizeDeviceTypeName(resolve(option)?.name ?? option) === normalizeDeviceTypeName(name));
      let options = normalizeSignalCableOptions(name,
        (savedKey ? settings.options[savedKey] : undefined) ?? defaultSignalCableOptions(name, settings.section));
      if (name === 'DET' && options.useDetectorPanel && !detectorPanel) {
        throw new Error('请先导入侦测器面板详细表。');
      }
      const detectorKey = detectorPanelKey(id);
      const panelDestination = name === 'DET' && options.useDetectorPanel
        ? detectorPanel?.destinations.get(detectorKey) ?? '未找到' : undefined;
      const crackerPower = name === 'DET' && options.separateCrackerPower && (
        detectorPanel?.crackers.has(detectorKey) || group.some(point =>
          !point.cancelled && /(?:^|[\s、，,；;])(?:带|含|有)?(?:热)?裂解器(?:$|[\s、，,；;])/.test(point.remark),
        )
      );
      const effective = { ...config, customPoints: actual.map(({ point, suffix }) => ({
        tagName: suffix.replace(/^_/, ''), ioType: point.ioType, comment: '',
      })) };
      let remarkKey: string | undefined;
      if (!parent && name !== 'TEST' && group.some(point => point.remark.trim())) {
        const count = group.map(point => parseValveCountRemark(point.remark)).find(Boolean);
        const remark = [preset?.name, count && `${count.inputValves}进${count.outputValves}出`,
          group.some(point => hasExpansionValveRemark(point.remark)) && '带扩充口气动阀'].filter(Boolean).join('、');
        // 不按设备编号、IO 顺序或备注中的说明文字拆组。单纯取消点位也不触发备注配置。
        const signature = (list: typeof expected) => JSON.stringify(list.map(point =>
          typeKey(point.ioType, point.tagName.slice(id.length))).sort());
        if (remark && signature(expected) !== signature(preset ? generateDevicePoints(id, definition) : basePoints)) {
          remarkKey = JSON.stringify([name, remark, actual.map(({ point, suffix }) => typeKey(point.ioType, suffix)).sort()]);
          let entry = remarkGroups.get(remarkKey);
          if (!entry) {
            entry = { key: remarkKey, remark, ids: [], effective, inherited: options,
              original: calculateSignalCable(definition, options),
              sizing: calculateSignalCable(effective, { ...options, usedCable: undefined }) };
            remarkGroups.set(remarkKey, entry);
          }
          entry.ids.push(id);
          const cable = confirmed?.get(remarkKey);
          if (confirmed && !cable) continue;
          if (cable) options = { ...options, usedCable: cable };
        }
      }
      const sizing = calculateSignalCable(effective, options);
      if (sizing.vmpOnlyPT && sizing.cableError) throw new Error(sizing.cableError);
      const segments = options.usedCable ?? parseSignalCable(sizing.wireType);
      if (!segments?.length) throw new Error('没有可用的线型。');

      const relay = settings.doConnection;
      const isLau = name === 'LAU' && actual.every(item => item.point.ioType === 'DO' &&
        ['_G', '_Y', '_R', '_BZ', '_R_BZ'].includes(nameKey(item.suffix)));
      const isSei = name === 'SEI';
      const supplyKey = normalizeCabinetName(cabinet);
      const supply = (supplyCounts.get(supplyKey) ?? 0) + 1;
      const ground = 'X11:' + supply + ':0V';
      const power = 'X10:' + supply + ':24V';
      const baseOf = (point: ImportedIODetail) => point.terminalBase.trim().replace(/\s*[+\-−]$/, '');
      const supplyCore = (label: '24V' | '0V', terminal: string): Core => ({
        key: 'supply:' + label, suffix: '_' + label, label: isLau ? '' : label,
        sourceTag: isLau ? undefined : id, terminal, shielded: false, ordinaryOnly: isSei,
      });
      const buildLampCores = (): Core[] => {
        if (segments.length !== 1) throw new Error('LAU 五行模板需要一根电缆。');
        const direct = relay.mode === 'relay-base';
        const contacts = relay.groups[0];
        const terminal = (point: ImportedIODetail, contact: 'COM' | 'NO' | 'NC') => {
          const base = direct ? point.relayBase.trim() : baseOf(point);
          if (!base) throw new Error(source(point) + (direct ? '：K 列缺少继电器底座基号。' : '：H 列缺少端子基号。'));
          return direct ? base + ':' + contacts[contact] : base + (contact === 'NC' ? '继电器常闭' : '-');
        };
        const rows = new Map(actual.map(item => [nameKey(item.suffix), item]));
        if (direct) {
          const pins = relay.groups.slice(0, relay.groupCount).flatMap(group => [group.COM, group.NO, group.NC]);
          if (pins.some(pin => !pin) || new Set(pins.map(pin => pin.toUpperCase())).size !== pins.length) {
            throw new Error('继电器底座触点编号须填写完整且互不重复。');
          }
        }
        const yellow = rows.get('_Y')?.point;
        const hasExpected = (suffix: string) => expected.some(point => nameKey(point.tagName) === nameKey(id + suffix));
        const slots = ['_G', '_Y', hasExpected('_R_BZ') ? '_R_BZ' : '_R', '_BZ'];
        return [...slots.map((slot): Core => {
          const item = rows.get(slot);
          const fallbackGreen = slot === '_G' && !item && yellow && !hasExpected('_G');
          const point = item?.point ?? (fallbackGreen ? yellow : undefined);
          if (!point) return { key: slot, suffix: slot, terminal: '', label: '', shielded: false, blank: true };
          return {
            key: slot, suffix: slot, label: '', shielded: false,
            terminal: terminal(point, fallbackGreen ? 'NC' : 'NO'),
            terminalKind: direct || fallbackGreen ? undefined : 'DO',
            supplyFeed: item ? (direct ? terminal(point, 'COM') : baseOf(point) + '+') : undefined,
          };
        }), supplyCore('0V', ground)];
      };
      const deviceRelayOwners = new Map<string, ImportedIODetail>();
      if (relay.mode === 'relay-base') {
        for (const { point } of actual) {
          if (point.ioType !== 'DO' || !point.relayBase) continue;
          const ownerKey = `${normalizeCabinetName(cabinet)}:${nameKey(point.relayBase)}`;
          const previous = relayOwners.get(ownerKey) ?? deviceRelayOwners.get(ownerKey);
          if (previous) throw new Error(`${source(point)}：底座 ${point.relayBase} 已用于 ${source(previous)} 的 ${previous.tagName}。`);
          deviceRelayOwners.set(ownerKey, point);
        }
      }

      const buildCores = (diCommon: boolean, doCommon: boolean) => {
        const cores: Core[] = [];
        const lastDI = [...actual].reverse().find(({ point }) => point.ioType === 'DI')?.point;
        const lastDO = [...actual].reverse().find(({ point }) => point.ioType === 'DO')?.point;
        const sharedDI = diCommon && actual.filter(({ point }) => point.ioType === 'DI').length > 1;
        const sharedDO = doCommon && actual.filter(({ point }) => point.ioType === 'DO').length > 1;
        const contacts = relay.groups[0];
        for (const { point, suffix, sourceTag } of actual) {
          const directRelay = point.ioType === 'DO' && relay.mode === 'relay-base';
          const add = (role: string, terminal: string, shielded = false, tagSuffix = suffix, label = role, bridgeTerminal?: string) => {
            cores.push({ key: `${point.ioType}:${nameKey(tagSuffix)}:${role}`, suffix: tagSuffix,
              sourceTag: tagSuffix === suffix ? sourceTag : undefined, label, terminal, shielded, bridgeTerminal,
              terminalKind: directRelay || role === 'NC' ? undefined : point.ioType });
          };
          const base = point.terminalBase.trim().replace(/\s*[+\-−]$/, '');
          const green = name === 'LAU' && nameKey(suffix) === '_Y' &&
            !actual.some(item => item.point.ioType === 'DO' && nameKey(item.suffix) === '_G');
          if (!base && !directRelay) throw new Error(`${source(point)}：H 列缺少端子基号。`);
          if (directRelay || green) {
            if (!point.relayBase) throw new Error(`${source(point)}：K 列缺少继电器底座基号。`);
            const activeContacts = relay.groups.slice(0, relay.groupCount).flatMap(group => [group.COM, group.NO, group.NC]);
            if (activeContacts.some(value => !value) || new Set(activeContacts.map(value => value.toUpperCase())).size !== activeContacts.length) {
              throw new Error('继电器底座触点编号须填写完整且互不重复。');
            }
          }
          if (point.ioType === 'DI' || point.ioType === 'DO') {
            const common = point.ioType === 'DI' ? sharedDI : sharedDO;
            const last = point.ioType === 'DI' ? lastDI : lastDO;
            let positive = `${base}+`;
            let negative = `${base}-`;
            if (directRelay) {
              const feature = point.feature.trim().toUpperCase();
              if (feature !== 'NC' && feature !== 'NO') throw new Error(`${source(point)}：M 列 Feature 应填写 NO 或 NC。`);
              positive = `${point.relayBase}:${contacts[feature]}`;
              negative = `${point.relayBase}:${contacts.COM}`;
            }
            if (directRelay && !common) add('-', negative);
            add('+', positive, false, suffix, '+', point.ioType === 'DO' && sharedDO ? negative : undefined);
            if (!directRelay && !common) add('-', negative);
            if (common && point === last) {
              add('COM', negative, false, `_${point.ioType}_COM`, '-');
            }
            if (green) add('NC', `${point.relayBase}:${contacts.NC}`, false, '_G', '');
          } else {
            const mode = point.ioType === 'AO' ? 'signal'
              : sizing.analogInputs.find(input => nameKey(input.suffix) === nameKey(suffix.slice(1)))?.mode ?? 'powered';
            const roles = {
              signal: ['+', '-'], powered: ['24V', '+', '-'], 'four-wire': ['24V', '+', '-', '0V'], loop: ['24V', '+'],
            }[mode];
            const splitSupply = !sizing.vmpOnlyPT && (mode === 'powered' || mode === 'four-wire')
              && segments.some(segment => segment.type === 'KVVR');
            for (const role of roles) {
              add(role, `${base} ${role}`, !splitSupply || role === '+' || role === '-');
            }
          }
        }
        if (isSei) {
          return [...cores.filter(core => core.key.startsWith('DI:')),
            supplyCore('24V', power), supplyCore('0V', ground),
            ...cores.filter(core => !core.key.startsWith('DI:'))];
        }
        return cores;
      };
      const capacity = segments.reduce((sum, segment) => sum + segment.cores, 0);
      const shieldCapacity = segments.reduce((sum, segment) => sum + (segment.type === 'KVVRP' ? segment.cores : 0), 0);
      const fits = (cores: Core[]) => cores.filter(core => !core.blank).length <= capacity &&
        cores.filter(core => core.shielded).length <= shieldCapacity &&
        cores.filter(core => core.ordinaryOnly).length <= capacity - shieldCapacity &&
        (!isLau || cores.every((core, index) => core.blank || index === 4 || index + 1 <= capacity));
      let diCommon = false;
      let doCommon = false;
      let cores = isLau ? buildLampCores() : buildCores(diCommon, doCommon);
      if (!isLau && !fits(cores) && options.diCommonTerminal) {
        diCommon = true;
        cores = buildCores(diCommon, doCommon);
      }
      if (!isLau && !fits(cores) && options.doCommonTerminal) {
        doCommon = true;
        cores = buildCores(diCommon, doCommon);
      }
      if (!fits(cores)) throw new Error(`线型 ${formatSignalCable(segments)} 无法容纳实际线芯，请单独核对该设备，计算规格为 ${sizing.wireType}。`);

      const remaining = segments.map(segment => segment.cores);
      const ptSegment = sizing.vmpOnlyPT ? segments.findIndex(segment => segment.type === 'KVVRP' && segment.cores >= 3) : -1;
      const assigned = new Map<Core, number>();
      const ordered = [...cores.filter(core => core.shielded), ...cores.filter(core => core.ordinaryOnly),
        ...cores.filter(core => !core.blank && !core.shielded && !core.ordinaryOnly)];
      for (const core of ordered) {
        let segment = ptSegment >= 0 ? ptSegment
          : segments.findIndex((wire, index) => remaining[index] > 0 && wire.type === (core.shielded ? 'KVVRP' : 'KVVR'));
        if (segment < 0) segment = remaining.findIndex(value => value > 0);
        remaining[segment]--;
        assigned.set(core, segment);
      }
      const numbers = segments.map(() => 0);
      const planned = cores.map((core, index) => {
        const segment = assigned.get(core) ?? 0;
        let number: number | '' = core.blank ? '' : ++numbers[segment];
        if (isLau) {
          number = index === 4 ? Math.min(5, capacity) : core.blank && capacity < 5 ? '' : index + 1;
        }
        return { ...core, number, segment };
      });
      const cableId = parent ? `${id}_TEST` : id;
      devices.push({ id: cableId, type: name, presetName: parent ? undefined : preset?.name, remarkKey, cabinet, prefix: prefix.padStart(2, '0'), cable: formatSignalCable(segments), segments, panelDestination,
        cores: planned.sort((a, b) => a.segment - b.segment).map(core => ({
          ...core,
          suffix: parent ? '' : core.suffix,
          sourceTag: parent ? core.sourceTag ?? id + core.suffix : core.sourceTag,
        })) });
      if (panelDestination === '未找到') warnings.push(`${id}：在侦测器面板详细表中未找到对应设备，请核对「设备名称」列。`);
      if (crackerPower) {
        const powerSegments = [{ type: 'KVVR' as const, cores: 2, section: options.section }];
        const crackerId = detectorCrackerId(id);
        devices.push({
          id: crackerId, type: name, presetName: '热裂解供电', cabinet, prefix: prefix.padStart(2, '0'),
          cable: formatSignalCable(powerSegments), segments: powerSegments,
          panelDestination,
          cores: [
            { ...supplyCore('24V', power), suffix: '', sourceTag: crackerId, number: 1, segment: 0 },
            { ...supplyCore('0V', ground), suffix: '', sourceTag: crackerId, number: 2, segment: 0 },
          ],
        });
      }
      if (isLau || isSei || crackerPower) supplyCounts.set(supplyKey, supply);
      for (const [key, point] of deviceRelayOwners) relayOwners.set(key, point);
    } catch (error) {
      addIssue(definition?.name ?? (main.equipmentType || '未填写设备类型'), id, sources, String(error instanceof Error ? error.message : error));
    }
  }
  return { devices, remarkGroups, issues: [...issues].map(([type, entries]) => ({ type, entries })), warnings, conflicts };
}
