import { resolveSignalDeviceAlias } from '../../types';

export interface EquipmentTypeSource {
  equipmentId: string;
  equipmentType: string;
  sheet: string;
  row: number;
}

export interface EquipmentTypeConflict {
  equipmentId: string;
  sources: EquipmentTypeSource[];
}

/**
 * IO 详情中的 Equipment 类型以设备为单位保持一致。
 * TEST 是 LAU 的派生点，EMO_NC/EMO_NO 是 EMO 的派生点，因此保留为允许组合。
 */
export function normalizeEquipmentTypeForConsistency(type: string): string {
  const normalized = resolveSignalDeviceAlias(type).trim().toLocaleUpperCase().replace(/\s+/g, '');
  if (normalized === 'EMO_NC' || normalized === 'EMO_NO') return 'EMO';
  return normalized;
}

export function normalizeEquipmentIdForConsistency(id: string): string {
  return id
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/-/g, '_')
    .toLocaleUpperCase();
}

export function areEquipmentTypesCompatible(first: string, second: string): boolean {
  const firstType = normalizeEquipmentTypeForConsistency(first);
  const secondType = normalizeEquipmentTypeForConsistency(second);
  if (firstType === secondType) return true;
  return (firstType === 'LAU' && secondType === 'TEST')
    || (firstType === 'TEST' && secondType === 'LAU');
}

export function findEquipmentTypeConflicts(rows: EquipmentTypeSource[]): EquipmentTypeConflict[] {
  const groups = new Map<string, EquipmentTypeSource[]>();
  rows.forEach((row) => {
    const id = normalizeEquipmentIdForConsistency(row.equipmentId);
    const type = row.equipmentType.trim();
    if (!id || !type) return;
    const list = groups.get(id) ?? [];
    list.push(row);
    groups.set(id, list);
  });

  const conflicts: EquipmentTypeConflict[] = [];
  groups.forEach((sources, equipmentId) => {
    const representatives: EquipmentTypeSource[] = [];
    sources.forEach((source) => {
      if (!representatives.some((representative) => areEquipmentTypesCompatible(representative.equipmentType, source.equipmentType))) {
        representatives.push(source);
      }
    });
    if (representatives.length > 1) conflicts.push({ equipmentId, sources });
  });
  return conflicts;
}

export function formatEquipmentTypeConflict(conflict: EquipmentTypeConflict): string {
  const details = conflict.sources
    .map((source) => `${source.equipmentType || '空'}（${source.sheet} 第${source.row}行）`)
    .join('、');
  return `Equipment ID“${conflict.sources[0]?.equipmentId || conflict.equipmentId}”归属于多个设备类型：${details}`;
}
