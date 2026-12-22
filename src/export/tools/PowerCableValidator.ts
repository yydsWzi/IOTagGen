/**
 * 电力拉线表校验器
 *
 * 对导入的电力负载表数据进行完整校验：
 * 1. 空开P数与R/S/T相列的一致性
 * 2. 线缆芯数与空开类型的匹配
 * 3. 需要用户确认的情况（如1芯自动展开条件不满足）
 * 4. 同种类型（空开P数 + 当前线型完全一致）合并为一条显示
 */

import type { PowerPanelSheet, PowerLoadRow } from '../../types/powerCable';
import {
  generatePullSheetLineType,
  getBreakerInfo,
  parseCableType,
} from './CableTypeParser';
import type { BreakerType } from './CableTypeParser';

// ─── 类型定义 ─────────────────────────────────────────────

/** 校验问题类别 */
export type IssueCategory = 'phase-mismatch' | 'core-mismatch' | 'needs-confirmation' | 'empty-linetype' | 'duplicate-device';

/** 单条校验错误 */
export interface ValidationIssue {
  /** 行索引（在 rows 数组中的 index） */
  rowIndex: number;
  /** 空开编号 */
  breakerName: string;
  /** 设备名称 */
  device: string;
  /** 所属 Panel */
  panelName: string;
  /** 错误类别 */
  category: IssueCategory;
  /** 错误描述 */
  message: string;
  /** 当前线型文本（可编辑） */
  currentLineType: string;
  /** 期望芯数 */
  expectedCores: number | null;
  /** 实际芯数 */
  actualCores: number | null;
  /** 空开类型 */
  breakerType: BreakerType | null;
  /** 空开P数 */
  poles: number | null;
  /** 开关型号（仅显示，供用户参考判断P数） */
  breakerModel: string;
}

/** 校验结果分组（同种类型合并显示） */
export interface ValidationGroup {
  /** 分组唯一键：poles + currentLineType */
  groupKey: string;
  /** 空开类型描述 */
  breakerTypeLabel: string;
  /** 期望芯数 */
  expectedCores: number | null;
  /** 当前线型（合并后的代表性线型） */
  currentLineType: string;
  /** 该分组下所有问题条目（合并条目列表） */
  issues: ValidationIssue[];
}

/** 完整校验结果 */
export interface ValidationResult {
  /** 是否有错误或需要确认 */
  hasErrors: boolean;
  /** 分组后的校验问题 */
  groups: ValidationGroup[];
  /** 所有问题条目的平铺列表 */
  allIssues: ValidationIssue[];
}

/** 输出预览条目（双拼/自动展开条目的输出线型示例） */
export interface OutputPreviewItem {
  /** 所属 Panel */
  panelName: string;
  /** 空开编号 */
  breakerName: string;
  /** 设备名称 */
  device: string;
  /** 空开P数 */
  poles: number | null;
  /** 开关型号 */
  breakerModel: string;
  /** 原始线型 */
  originalLineType: string;
  /** 解析后的输出线型（用户可编辑） */
  outputLineType: string;
  /** 逻辑芯数 */
  totalCores: number;
  /** 行索引（用于写回 panels） */
  rowIndex: number;
  /** 展开类型 */
  expandType: 'double-splice' | 'auto-expand' | 'other';
}

/** 输出预览合并组（相同原始线型的条目合并为一行） */
export interface OutputPreviewGroup {
  /** 原始线型（合并键） */
  originalLineType: string;
  /** P数（合并组内应一致） */
  poles: number | null;
  /** 开关型号（取第一个非空的） */
  breakerModel: string;
  /** 解析后的输出线型（用户可编辑，同步到所有合并条目） */
  outputLineType: string;
  /** 逻辑芯数 */
  totalCores: number;
  /** 展开类型（取第一个条目的） */
  expandType: 'double-splice' | 'auto-expand' | 'other';
  /** 合并前的所有条目详情 */
  items: OutputPreviewItem[];
}

// ─── 校验函数 ─────────────────────────────────────────────

/**
 * 对所有 Panel 数据执行校验
 */
export function validateAllPanels(panels: PowerPanelSheet[]): ValidationResult {
  const allIssues: ValidationIssue[] = [];

  for (const panel of panels) {
    const panelIssues = validatePanel(panel);
    allIssues.push(...panelIssues);
  }

  // 同种类型合并分组（空开P数 + 当前线型一致）
  const groups = groupIssues(allIssues);

  return {
    hasErrors: allIssues.length > 0,
    groups,
    allIssues,
  };
}

/**
 * 对单个 Panel 进行校验
 *
 * 校验项：
 * 1. 设备名称重复检测（STS/UPS 冗余回路允许重复）
 * 2. 线型为空检测（非 SPARE 且非 STS/UPS 备用条目）
 * 3. 空开P数与R/S/T相列的一致性
 * 4. 线缆芯数与空开类型的匹配
 * 5. 需要用户确认的情况（如1芯自动展开条件不满足）
 */
function validatePanel(panel: PowerPanelSheet): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // ── 预计算：设备名称频率 & STS/UPS 备用行标记 ──
  const deviceNameMap = new Map<string, number[]>();
  for (let i = 0; i < panel.rows.length; i++) {
    const row = panel.rows[i];
    if (row.name === 'Q01' && panel.meta.currentLayout !== 'single-current') continue;
    if (!row.device || !row.device.trim()) continue;
    if (/SPARE/i.test(row.device)) continue;
    const name = row.device.trim();
    if (!deviceNameMap.has(name)) deviceNameMap.set(name, []);
    deviceNameMap.get(name)!.push(i);
  }

  // STS/UPS/MP 设备：线型为空时允许（盘柜跳线，负载在其他地方体现）
  const stsUpsSpareRows = new Set<number>();
  for (const [name, indices] of deviceNameMap) {
    if (!/STS|UPS|MP/i.test(name)) continue;
    for (const idx of indices) {
      if (!panel.rows[idx].cableLineType?.trim()) {
        stsUpsSpareRows.add(idx);
      }
    }
  }

  for (let i = 0; i < panel.rows.length; i++) {
    const row = panel.rows[i];

    // 跳过 Q01（盘柜自身总空开）
    if (row.name === 'Q01' && panel.meta.currentLayout !== 'single-current') continue;
    const lineType = row.cableLineType ?? '';

    // 跳过预留点位（设备名称包含 SPARE，不区分大小写）
    if (row.device && /SPARE/i.test(row.device)) continue;

    // ── 设备名称重复检测 ──
    if (row.device && row.device.trim()) {
      const name = row.device.trim();
      const indices = deviceNameMap.get(name);
      if (indices && indices.length > 1 && !/STS|UPS|MP/i.test(name)) {
        issues.push({
          rowIndex: i,
          breakerName: row.name,
          device: row.device,
          panelName: panel.meta.panelName,
          category: 'duplicate-device',
          message: `设备名称「${name}」在本盘柜中重复出现 ${indices.length} 次`,
          currentLineType: lineType,
          expectedCores: null,
          actualCores: null,
          breakerType: null,
          poles: row.poles,
          breakerModel: row.breakerModel,
        });
      }
    }

    // ── 线型为空检测 ──
    if (!lineType.trim()) {
      // STS/UPS 冗余备用条目允许线型为空
      if (stsUpsSpareRows.has(i)) continue;
      if (row.device && row.device.trim()) {
        issues.push({
          rowIndex: i,
          breakerName: row.name,
          device: row.device,
          panelName: panel.meta.panelName,
          category: 'empty-linetype',
          message: `设备「${row.device}」的线型为空，请补充线型后导出`,
          currentLineType: '',
          expectedCores: null,
          actualCores: null,
          breakerType: null,
          poles: row.poles,
          breakerModel: row.breakerModel,
        });
      }
      continue; // 线型为空，跳过后续校验
    }

    if (panel.meta.currentLayout === 'single-current') {
      // 只有一列电流时，不能从极数推断交流相位或接地芯。
      if (!parseCableType(lineType)) issues.push({
        rowIndex: i, breakerName: row.name, device: row.device, panelName: panel.meta.panelName,
        category: 'needs-confirmation', message: '无法从所选线型读出芯数，请核对规格后手动修正。',
        currentLineType: lineType, expectedCores: null, actualCores: null,
        breakerType: null, poles: row.poles, breakerModel: row.breakerModel,
      });
      continue;
    }
    // ── 空开P数和R/S/T相校验 ──
    const breakerInfo = getBreakerInfo(row.poles, row.rPhase, row.sPhase, row.tPhase, row.device);

    if (breakerInfo.error) {
      issues.push({
        rowIndex: i,
        breakerName: row.name,
        device: row.device,
        panelName: panel.meta.panelName,
        category: 'phase-mismatch',
        message: breakerInfo.error,
        currentLineType: lineType,
        expectedCores: breakerInfo.expectedCores,
        actualCores: null,
        breakerType: breakerInfo.breakerType,
        poles: row.poles,
        breakerModel: row.breakerModel,
      });
      continue;
    }

    // ── 线缆校验（仅在有备注/线型时） ──
    const result = generatePullSheetLineType(
      lineType,
      breakerInfo.breakerType!,
      row.poles
    );

    // 需要用户确认的情况（如1芯展开条件不满足）
    if (result.needsConfirmation && result.confirmReason) {
      issues.push({
        rowIndex: i,
        breakerName: row.name,
        device: row.device,
        panelName: panel.meta.panelName,
        category: 'needs-confirmation',
        message: result.confirmReason,
        currentLineType: lineType,
        expectedCores: breakerInfo.expectedCores,
        actualCores: result.totalCores,
        breakerType: breakerInfo.breakerType,
        poles: row.poles,
        breakerModel: row.breakerModel,
      });
    }
    // 芯数不匹配
    else if (result.totalCores > 0 && breakerInfo.expectedCores !== null && result.totalCores !== breakerInfo.expectedCores) {
      issues.push({
        rowIndex: i,
        breakerName: row.name,
        device: row.device,
        panelName: panel.meta.panelName,
        category: 'core-mismatch',
        message: `线缆芯数不匹配：空开 ${row.poles}P 期望 ${breakerInfo.expectedCores} 芯，但线型 "${lineType}" 解析为 ${result.totalCores} 芯`,
        currentLineType: lineType,
        expectedCores: breakerInfo.expectedCores,
        actualCores: result.totalCores,
        breakerType: breakerInfo.breakerType,
        poles: row.poles,
        breakerModel: row.breakerModel,
      });
    }
  }

  return issues;
}

/**
 * 同种类型问题合并分组
 * 分组依据：空开P数 + 当前线型完全一致 → 同组
 */
function groupIssues(issues: ValidationIssue[]): ValidationGroup[] {
  const groupMap = new Map<string, ValidationGroup>();

  for (const issue of issues) {
    const groupKey = `${issue.category}|${issue.poles ?? 'null'}|${issue.currentLineType ?? ''}`;

    if (!groupMap.has(groupKey)) {
      const typeLabel = issue.breakerType === 'three-phase'
        ? `三相空开 (${issue.poles}P)`
        : issue.breakerType === 'single-phase'
          ? `单相空开 (${issue.poles}P)`
          : `未知空开 (${issue.poles ?? '?'}P)`;

      groupMap.set(groupKey, {
        groupKey,
        breakerTypeLabel: typeLabel,
        expectedCores: issue.expectedCores,
        currentLineType: issue.currentLineType,
        issues: [],
      });
    }

    groupMap.get(groupKey)!.issues.push(issue);
  }

  return Array.from(groupMap.values());
}

/**
 * 应用修正后重新校验单条记录
 */
export function revalidateAfterFix(
  row: PowerLoadRow,
  panelName: string,
  rowIndex: number
): ValidationIssue | null {
  // 线型为空检测
  const lineType = row.cableLineType ?? '';
  if (!lineType.trim()) {
    if (row.device && row.device.trim()) {
      return {
        rowIndex,
        breakerName: row.name,
        device: row.device,
        panelName,
        category: 'empty-linetype',
        message: `设备「${row.device}」的线型为空，请补充线型后导出`,
        currentLineType: '',
        expectedCores: null,
        actualCores: null,
        breakerType: null,
        poles: row.poles,
        breakerModel: row.breakerModel,
      };
    }
    return null;
  }

  const breakerInfo = getBreakerInfo(row.poles, row.rPhase, row.sPhase, row.tPhase, row.device);

  if (breakerInfo.error) {
    return {
      rowIndex,
      breakerName: row.name,
      device: row.device,
      panelName,
      category: 'phase-mismatch',
      message: breakerInfo.error,
      currentLineType: lineType,
      expectedCores: breakerInfo.expectedCores,
      actualCores: null,
      breakerType: breakerInfo.breakerType,
      poles: row.poles,
      breakerModel: row.breakerModel,
    };
  }

  const result = generatePullSheetLineType(lineType, breakerInfo.breakerType!, row.poles);

  if (result.needsConfirmation && result.confirmReason) {
    return {
      rowIndex,
      breakerName: row.name,
      device: row.device,
      panelName,
      category: 'needs-confirmation',
      message: result.confirmReason,
      currentLineType: lineType,
      expectedCores: breakerInfo.expectedCores,
      actualCores: result.totalCores,
      breakerType: breakerInfo.breakerType,
      poles: row.poles,
      breakerModel: row.breakerModel,
    };
  }

  if (result.totalCores > 0 && breakerInfo.expectedCores !== null && result.totalCores !== breakerInfo.expectedCores) {
    return {
      rowIndex,
      breakerName: row.name,
      device: row.device,
      panelName,
      category: 'core-mismatch',
      message: `线缆芯数不匹配：空开 ${row.poles}P 期望 ${breakerInfo.expectedCores} 芯，但线型 "${lineType}" 解析为 ${result.totalCores} 芯`,
      currentLineType: lineType,
      expectedCores: breakerInfo.expectedCores,
      actualCores: result.totalCores,
      breakerType: breakerInfo.breakerType,
      poles: row.poles,
      breakerModel: row.breakerModel,
    };
  }

  return null;
}

/** 判断设备名是否为 STS/UPS/MP 盘柜跳线 */
export function isPanelJumperDevice(deviceName: string): boolean {
  return !!deviceName && /STS|UPS|MP/i.test(deviceName);
}

/**
 * 生成输出预览列表
 * 筛选所有双拼线及 3/4P 空开 1 芯自动展开的条目，展示输出线型供用户确认
 */
export function generateOutputPreview(panels: PowerPanelSheet[]): OutputPreviewGroup[] {
  const items: OutputPreviewItem[] = [];

  for (const panel of panels) {
    if (panel.meta.currentLayout === 'single-current') continue;
    for (let i = 0; i < panel.rows.length; i++) {
      const row = panel.rows[i];
      if (row.name === 'Q01') continue;
      if (row.device && /SPARE/i.test(row.device)) continue;
      const lineType = row.cableLineType ?? '';
      if (!lineType.trim()) continue;

      const breakerInfo = getBreakerInfo(row.poles, row.rPhase, row.sPhase, row.tPhase, row.device);
      if (!breakerInfo.breakerType) continue;

      const result = generatePullSheetLineType(lineType, breakerInfo.breakerType, row.poles);
      if (result.needsConfirmation || !result.lineType) continue;

      // 判断是否为双拼或自动展开条目
      const isDoubleSplice = lineType.includes('双拼');
      const isAutoExpand = result.lineType !== lineType && !isDoubleSplice;

      if (isDoubleSplice || isAutoExpand) {
        items.push({
          panelName: panel.meta.panelName,
          breakerName: row.name,
          device: row.device,
          poles: row.poles,
          breakerModel: row.breakerModel,
          originalLineType: lineType,
          outputLineType: result.lineType,
          totalCores: result.totalCores,
          rowIndex: i,
          expandType: isDoubleSplice ? 'double-splice' : isAutoExpand ? 'auto-expand' : 'other',
        });
      }
    }
  }

  // 按原始线型合并分组
  const groupMap = new Map<string, OutputPreviewGroup>();
  for (const item of items) {
    const groupKey = item.originalLineType;
    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, {
        originalLineType: item.originalLineType,
        poles: item.poles,
        breakerModel: item.breakerModel || '',
        outputLineType: item.outputLineType,
        totalCores: item.totalCores,
        expandType: item.expandType,
        items: [],
      });
    }
    groupMap.get(groupKey)!.items.push(item);
  }

  return Array.from(groupMap.values());
}
