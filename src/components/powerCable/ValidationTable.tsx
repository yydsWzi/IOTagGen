/**
 * 线缆芯数校验表格组件
 *
 * 逐条展示校验问题，支持列筛选和复制粘贴批量修正。
 * 类别区分：
 * - 红色：phase-mismatch / core-mismatch / empty-linetype（错误）
 * - 黄色：needs-confirmation / duplicate-device（警告）
 *
 * 空线型（empty-linetype）为阻断性错误，必须修正后才能导出。
 */

import { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useSessionPanelActive } from '../SessionPanel';
import { HotTable } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import { CheckCircle2, RefreshCw, Download, AlertTriangle, FileSpreadsheet, Info, X } from 'lucide-react';
import * as XLSX from 'xlsx-js-style';
import 'handsontable/styles/handsontable.min.css';
import type { ValidationResult, ValidationIssue } from '../../export/tools/PowerCableValidator';
import type { PowerPanelSheet } from '../../types/powerCable';
import { validateAllPanels } from '../../export/tools/PowerCableValidator';

registerAllModules();

interface ValidationTableProps {
  validation: ValidationResult;
  panels: PowerPanelSheet[];
  onConfirm: (panels: PowerPanelSheet[], exportFileName?: string) => void;
  onRevalidate?: (panels: PowerPanelSheet[]) => void;
  forceExportRef?: React.RefObject<(() => void) | null>;
  exportFileName?: string;
  onExportFileNameChange?: (name: string) => void;
}

/** 列索引常量 */
const COL = {
  PANEL: 0,        // 盘柜
  BREAKER: 1,      // 空开编号
  DEVICE: 2,       // 设备
  POLES: 3,        // P数（相数不匹配时可编辑）
  MODEL: 4,        // 开关型号（仅显示）
  CATEGORY: 5,     // 类别
  MESSAGE: 6,      // 描述
  LINE_TYPE: 7,    // 当前线型
  CORRECTED: 8,    // 修正后线型（用户可编辑）
} as const;

const COL_HEADERS = ['盘柜', '空开编号', '设备', 'P数', '开关型号', '类别', '描述', '当前线型', '修正后线型'];
const COL_WIDTHS = [100, 80, 120, 50, 120, 80, 300, 180, 180];

/** 类别配置：键=category值，含标签、颜色样式、严重等级 */
const CATEGORY_CONFIG: Record<string, { label: string; colorClass: string; dotClass: string; badgeClass: string; level: 'error' | 'warning' }> = {
  'phase-mismatch': {
    label: '相数不匹配',
    colorClass: 'text-red-400',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-500/15 text-red-400 border-red-500/30 hover:bg-red-500/25',
    level: 'error',
  },
  'core-mismatch': {
    label: '芯数不匹配',
    colorClass: 'text-red-400',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-500/15 text-red-400 border-red-500/30 hover:bg-red-500/25',
    level: 'error',
  },
  'empty-linetype': {
    label: '线型为空',
    colorClass: 'text-red-400',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-500/15 text-red-400 border-red-500/30 hover:bg-red-500/25',
    level: 'error',
  },
  'needs-confirmation': {
    label: '待确认',
    colorClass: 'text-yellow-400',
    dotClass: 'bg-yellow-500',
    badgeClass: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30 hover:bg-yellow-500/25',
    level: 'warning',
  },
  'duplicate-device': {
    label: '设备重复',
    colorClass: 'text-yellow-400',
    dotClass: 'bg-yellow-500',
    badgeClass: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30 hover:bg-yellow-500/25',
    level: 'warning',
  },
};

/** 类别顺序（错误在前，警告在后） */
const CATEGORY_ORDER = ['phase-mismatch', 'core-mismatch', 'empty-linetype', 'needs-confirmation', 'duplicate-device'];

/** 类别标签（兼容旧代码） */
function getCategoryLabel(category: string): string {
  return CATEGORY_CONFIG[category]?.label ?? '未知';
}

/** 判断类别是否为警告（黄色） */
function isWarningCategory(category: string): boolean {
  return category === 'needs-confirmation' || category === 'duplicate-device';
}

/** 校验规则详情数据 */
const VALIDATION_RULES = [
  {
    title: '1. 空开P数与R/S/T相列一致性校验',
    category: 'phase-mismatch',
    severity: 'error',
    rules: [
      { desc: '三相空开（3P / 4P）', detail: 'R/S/T 相列应恰好有 3 个非空值。若非空数量 ≠ 3，则报「相数不匹配」。' },
      { desc: '单相空开（1P / 2P）', detail: 'R/S/T 相列应恰好有 1 个非空值。若非空数量 ≠ 1，则报「相数不匹配」。' },
      { desc: 'P数为空', detail: '无法判断空开类型（三相/单相），直接报「相数不匹配」。' },
      { desc: 'P数异常', detail: 'P数不在 1~4 范围内时，报「相数不匹配」并提示仅支持 1/2/3/4P。' },
      { desc: 'STS/UPS/MP 特殊处理', detail: '设备名含 STS/UPS/MP 且 R/S/T 全部为空时，允许通过（盘柜跳线场景）。' },
    ],
  },
  {
    title: '2. 线缆芯数与空开类型匹配校验',
    category: 'core-mismatch',
    severity: 'error',
    rules: [
      { desc: '三相空开期望 5 芯', detail: '3P/4P 空开期望线缆总芯数为 5（3根相线 + 1根零线 + 1根地线）。解析线型后的实际芯数 ≠ 5 则报错。' },
      { desc: '单相空开期望 3 芯', detail: '1P/2P 空开期望线缆总芯数为 3（1根相线 + 1根零线 + 1根地线）。解析线型后的实际芯数 ≠ 3 则报错。' },
      { desc: '线型解析', detail: '从所选线型列解析电缆型号、芯数和线径。支持多段拼接（如 "YJV 5*16mm²+BVR 1*16mm²"），各段芯数累加为总芯数。' },
      { desc: '单电流表', detail: 'DCP 等只有 R 电流列的负载表按线型芯数展开，不执行交流相数与期望芯数校验。' },
      { desc: '双拼线计算', detail: '含「双拼」的线型，芯数按双拼根数展开后计算（如三相双拼展开为 *4 = 4芯 + 1接地 = 5芯）。' },
    ],
  },
  {
    title: '3. 线型为空检测',
    category: 'empty-linetype',
    severity: 'error',
    rules: [
      { desc: '阻断性错误', detail: '所选列线型为空时，该条目为阻断性错误，必须补充线型后才能通过校验导出。' },
      { desc: '跳过规则', detail: '以下情况允许线型为空：① 设备名含 SPARE（预留点位）；② STS/UPS/MP 设备且无其他同名条目时（盘柜跳线）。' },
      { desc: '修正方式', detail: '在校验结果表格的「修正后线型」列中填入正确线型，然后点击「应用修正并重新校验」。' },
    ],
  },
  {
    title: '4. 需用户确认的情况',
    category: 'needs-confirmation',
    severity: 'warning',
    rules: [
      { desc: '三相 1芯自动展开条件不满足', detail: '三相空开搭配 1 芯主电缆时，若线径 ≥ 25mm² 则自动展开为 *4（4根相/零线 + 1接地）。若线径 < 25mm²，无法自动判断是否需要展开，标记为「待确认」。' },
      { desc: '自动展开逻辑', detail: '展开后格式示例："YJV 1*35mm²*4+接地*1"（4根1*35mm²并联 + 1根接地线）。' },
      { desc: '影响', detail: '待确认条目不阻断导出，但建议确认展开是否合理，避免线缆规格与实际不符。' },
    ],
  },
  {
    title: '5. 设备名称重复检测',
    category: 'duplicate-device',
    severity: 'warning',
    rules: [
      { desc: '同盘柜内设备名重复', detail: '同一配电盘柜中，若非 SPARE 设备名称出现多次（排除 STS/UPS/MP），标记为「设备重复」警告。' },
      { desc: 'STS/UPS/MP 豁免', detail: '设备名含 STS/UPS/MP 的条目豁免重复检测（冗余回路场景）。' },
      { desc: 'SPARE 跳过', detail: '设备名含 SPARE（不区分大小写）的条目不参与重复检测。' },
      { desc: '影响', detail: '重复设备名不阻断导出，但可能表示数据录入有误，建议检查。' },
    ],
  },
  {
    title: '6. 跳过校验导出说明',
    category: null,
    severity: 'info',
    rules: [
      { desc: '以线型为准', detail: '点击「跳过校验导出」时，使用当前已确认的线型导出，忽略 P/RST 相数不匹配和芯数不匹配的问题。' },
      { desc: '空线型仍阻断', detail: '即使跳过校验，线型为空的条目仍然阻断导出，必须先补充线型。' },
      { desc: '建议', detail: '跳过校验前请确认所有相数和芯数问题已检查完毕，避免导出不符合规范的数据。' },
    ],
  },
];

/** 校验规则弹窗组件 */
function RulesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const active = useSessionPanelActive();
  if (!active || !open) return null;

  const severityStyle: Record<string, { border: string; badge: string; icon: string }> = {
    error: { border: 'border-red-500/30', badge: 'bg-red-500/15 text-red-400', icon: 'text-red-400' },
    warning: { border: 'border-yellow-500/30', badge: 'bg-yellow-500/15 text-yellow-400', icon: 'text-yellow-400' },
    info: { border: 'border-blue-500/30', badge: 'bg-blue-500/15 text-blue-400', icon: 'text-blue-400' },
  };

  const severityLabel: Record<string, string> = {
    error: '错误',
    warning: '警告',
    info: '说明',
  };

  const content = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4" style={{ position: 'fixed' }}>
      {/* 遮罩 */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      {/* 弹窗主体 */}
      <div className="relative bg-gray-800 border border-gray-600 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[80vh] flex flex-col">
        {/* 头部 */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-700 flex-shrink-0">
          <div className="flex items-center gap-2">
            <Info size={18} className="text-blue-400" />
            <h3 className="text-white font-semibold">校验规则说明</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-gray-700 text-gray-400 hover:text-white transition-colors"
          >
            <X size={16} />
          </button>
        </div>
        {/* 规则内容 */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {VALIDATION_RULES.map((section, sIdx) => {
            const style = severityStyle[section.severity] ?? severityStyle.info;
            const catCfg = section.category ? CATEGORY_CONFIG[section.category] : null;
            return (
              <div
                key={sIdx}
                className={`rounded-xl border ${style.border} p-4`}
              >
                <div className="flex items-center gap-2 mb-3">
                  {catCfg && <span className={`w-2 h-2 rounded-full ${catCfg.dotClass}`} />}
                  <h4 className="text-white font-medium text-sm">{section.title}</h4>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded ${style.badge}`}>
                    {severityLabel[section.severity]}
                  </span>
                </div>
                <div className="space-y-2 pl-4">
                  {section.rules.map((rule, rIdx) => (
                    <div key={rIdx} className="flex gap-2 text-xs">
                      <span className={`${style.icon} mt-0.5 flex-shrink-0`}>&#8226;</span>
                      <div>
                    <span className="text-gray-200 font-medium">{rule.desc}</span>
                    <p className="text-gray-400 mt-0.5 leading-relaxed">{rule.detail}</p>
                  </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {/* 底部 */}
        <div className="px-6 py-3 border-t border-gray-700 flex-shrink-0">
          <button
            onClick={onClose}
            className="w-full py-2 text-sm bg-gray-700 hover:bg-gray-600 text-white rounded-lg transition-colors"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}

export const ValidationTable = ({ validation, panels, onConfirm, onRevalidate, forceExportRef, exportFileName = '电力拉线表', onExportFileNameChange }: ValidationTableProps) => {
  const initHeight = Math.min(450, 50 + validation.allIssues.length * 38);
  const [tableHeight, setTableHeight] = useState(initHeight);
  const containerRef = useRef<HTMLDivElement>(null);
  const isResizing = useRef(false);
  const resizeStartY = useRef(0);
  const resizeStartH = useRef(0);

  // 规则弹窗状态
  const [showRules, setShowRules] = useState(false);

  // 当前激活的筛选类别（null=显示全部）
  const [activeFilterCategory, setActiveFilterCategory] = useState<string | null>(null);

  // 拖拽调整表格高度
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!isResizing.current) return;
      const delta = e.clientY - resizeStartY.current;
      const newH = Math.max(120, resizeStartH.current + delta);
      setTableHeight(newH);
    };
    const onMouseUp = () => { isResizing.current = false; };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const startResize = useCallback((e: React.MouseEvent) => {
    isResizing.current = true;
    resizeStartY.current = e.clientY;
    resizeStartH.current = tableHeight;
  }, [tableHeight]);

  const [currentPanels, setCurrentPanels] = useState<PowerPanelSheet[]>(panels);
  const [currentIssues, setCurrentIssues] = useState<ValidationIssue[]>(validation.allIssues);
  const hotRef = useRef<any>(null);

  // 构建表格数据：逐条
  const tableData = useMemo(() => {
    return currentIssues.map(issue => [
      issue.panelName,
      issue.breakerName,
      issue.device,
      issue.poles ?? '',
      issue.breakerModel || '',
      getCategoryLabel(issue.category),
      issue.message,
      issue.currentLineType,
      '', // 修正后线型（用户可编辑）
    ]);
  }, [currentIssues]);

  // 预计算每行类别，供 cells 回调使用
  const rowCategories = useMemo(() => currentIssues.map(i => i.category), [currentIssues]);

  // 按类别统计数量（仅统计当前存在的类别）
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const issue of currentIssues) {
      counts.set(issue.category, (counts.get(issue.category) ?? 0) + 1);
    }
    return counts;
  }, [currentIssues]);

  /** 点击类别标签：切换 Handsontable 的类别列筛选 */
  const handleCategoryFilter = useCallback((category: string) => {
    const hot = hotRef.current?.hotInstance;
    if (!hot) return;

    const filterPlugin = hot.getPlugin('filters');
    if (!filterPlugin) return;

    const label = getCategoryLabel(category);

    // 如果当前已选中该类别，则清除筛选（显示全部）
    if (activeFilterCategory === category) {
      filterPlugin.clearConditions();
      filterPlugin.filter();
      setActiveFilterCategory(null);
      return;
    }

    // 清除旧条件，设置新的类别列筛选
    filterPlugin.clearConditions();
    filterPlugin.addCondition(COL.CATEGORY, 'by_value', [[label]], true, true);
    filterPlugin.filter();
    setActiveFilterCategory(category);
  }, [activeFilterCategory]);

  /** 单元格配置 */
  const cells = useCallback((row: number, col: number) => {
    const cellProperties: any = {};
    const category = rowCategories[row];
    const isWarn = isWarningCategory(category);
    const isPhaseMismatch = category === 'phase-mismatch';

    if (col === COL.POLES && isPhaseMismatch) {
      cellProperties.type = 'text';
    } else if (col === COL.CORRECTED) {
      cellProperties.type = 'text';
    } else {
      cellProperties.type = 'text';
      cellProperties.readOnly = true;
    }

    if (col === COL.POLES && isPhaseMismatch) {
      cellProperties.className = '!text-blue-400 font-medium';
    }

    if (col === COL.CATEGORY) {
      cellProperties.className = (isWarn ? 'text-yellow-400' : 'text-red-400') + ' !text-[10px]';
    }
    if (col === COL.MESSAGE) {
      cellProperties.className = (isWarn ? 'text-yellow-300' : 'text-red-400') + ' !text-[10px]';
    }
    if (col === COL.MODEL) {
      cellProperties.className = 'text-gray-400 !text-[10px]';
    }

    return cellProperties;
  }, [rowCategories]);

  /** 从 Handsontable 读取用户修改的数据，应用到 panels */
  const applyTableEdits = useCallback((panelsToApply: PowerPanelSheet[]): PowerPanelSheet[] => {
    const hot = hotRef.current?.hotInstance;
    if (!hot) return panelsToApply;

    const sourceData = hot.getData() as string[][];
    const updatedPanels = panelsToApply.map(p => ({
      ...p,
      rows: p.rows.map(r => ({ ...r })),
    }));

    for (let rowIdx = 0; rowIdx < currentIssues.length; rowIdx++) {
      const issue = currentIssues[rowIdx];
      const panel = updatedPanels.find(p => p.meta.panelName === issue.panelName);
      if (!panel || !panel.rows[issue.rowIndex]) continue;
      const row = panel.rows[issue.rowIndex];

      const correctedLineType = sourceData[rowIdx]?.[COL.CORRECTED]?.trim();
      if (correctedLineType) {
        row.cableLineType = correctedLineType;
      }

      if (issue.category === 'phase-mismatch') {
        const newPolesStr = sourceData[rowIdx]?.[COL.POLES]?.trim();
        if (newPolesStr) {
          const newPoles = parseInt(newPolesStr, 10);
          if (!isNaN(newPoles) && newPoles >= 1 && newPoles <= 4) {
            row.poles = newPoles;
          }
        }
      }
    }

    return updatedPanels;
  }, [currentIssues]);

  /** 应用修正并重新校验 */
  const handleRevalidate = useCallback(() => {
    const updatedPanels = applyTableEdits(currentPanels);

    const result = validateAllPanels(updatedPanels);
    setCurrentIssues(result.allIssues);
    setCurrentPanels(updatedPanels);
    onRevalidate?.(updatedPanels);

    // 重新校验后清除激活的筛选
    setActiveFilterCategory(null);

    if (!result.hasErrors) {
      onConfirm(updatedPanels);
    }
  }, [currentPanels, onConfirm, onRevalidate, applyTableEdits]);

  /** 跳过校验直接导出 */
  const handleForceExport = useCallback(() => {
    const hasEmptyLineType = currentIssues.some(i => i.category === 'empty-linetype');
    if (hasEmptyLineType) {
      alert('存在线型为空的条目，请先补充线型后再导出。\n可在「修正后线型」列中填入线型，然后点击「应用修正并重新校验」。');
      return;
    }

    const updatedPanels = applyTableEdits(currentPanels);
    onConfirm(updatedPanels, exportFileName);
  }, [currentPanels, onConfirm, applyTableEdits, currentIssues, exportFileName]);

  // 将 handleForceExport 暴露给父组件的 forceExportRef
  useEffect(() => {
    if (forceExportRef) {
      (forceExportRef as any).current = handleForceExport;
      return () => {
        // 组件卸载后不能让父页全局导出继续调用旧表格闭包。
        if ((forceExportRef as any).current === handleForceExport) {
          (forceExportRef as any).current = null;
        }
      };
    }
  }, [handleForceExport, forceExportRef]);

  /** 导出校验结果到 Excel */
  const handleExportValidation = useCallback(() => {
    if (currentIssues.length === 0) {
      alert('当前没有校验问题，无需导出');
      return;
    }

    const headers = ['盘柜', '空开编号', '设备', 'P数', '开关型号', '类别', '描述', '当前线型'];
    const data = currentIssues.map(issue => [
      issue.panelName,
      issue.breakerName,
      issue.device,
      issue.poles ?? '',
      issue.breakerModel || '',
      getCategoryLabel(issue.category),
      issue.message,
      issue.currentLineType,
    ]);

    const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);

    ws['!cols'] = [
      { wch: 15 }, { wch: 10 }, { wch: 20 }, { wch: 6 },
      { wch: 15 }, { wch: 12 }, { wch: 50 }, { wch: 20 },
    ];

    const headerStyle: Partial<XLSX.CellStyle> = {
      font: { bold: true, color: { rgb: 'FFFFFF' } },
      fill: { fgColor: { rgb: '4B5563' } },
      alignment: { horizontal: 'center' },
    };
    for (let col = 0; col < headers.length; col++) {
      const cell = ws[XLSX.utils.encode_cell({ r: 0, c: col })];
      if (cell) cell.s = headerStyle;
    }

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '校验结果');
    XLSX.writeFile(wb, '校验结果.xlsx');
  }, [currentIssues]);

  const totalIssues = currentIssues.length;
  const hasNoErrors = totalIssues === 0;
  const hasBlockingErrors = currentIssues.some(i => i.category === 'empty-linetype');

  return (
    <div className="bg-gray-800 rounded-xl border border-gray-700 p-6">
      {/* 头部：标题 + 操作按钮 */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <span className="w-6 h-6 bg-yellow-500 text-white text-xs font-bold rounded-full flex items-center justify-center">3</span>
          <h2 className="text-white font-semibold">校验结果</h2>
          {!hasNoErrors && (
            <span className="text-xs text-gray-500">
              共 {totalIssues} 条
            </span>
          )}
          {/* 校验规则按钮 */}
          <button
            onClick={() => setShowRules(true)}
            className="flex items-center gap-1 px-2 py-1 text-xs bg-gray-700/80 hover:bg-gray-600 text-gray-400 hover:text-white rounded-md transition-colors"
            title="查看校验规则说明"
          >
            <Info size={12} />
            校验规则
          </button>
        </div>
        <div className="flex items-center gap-2">
          {!hasNoErrors && (
            <>
              <button
                onClick={handleRevalidate}
                className="flex items-center gap-1 px-3 py-1.5 text-xs bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors"
              >
                <RefreshCw size={12} />
                应用修正并重新校验
              </button>
              <button
                onClick={handleForceExport}
                className={`flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg transition-colors ${hasBlockingErrors ? 'bg-gray-700 text-gray-500 cursor-not-allowed' : 'bg-gray-600 hover:bg-gray-500 text-gray-300'}`}
                title={hasBlockingErrors ? '存在线型为空的条目，请先补充线型' : ''}
              >
                <Download size={12} />
                跳过校验导出
              </button>
              <button
                onClick={handleExportValidation}
                className="flex items-center gap-1 px-3 py-1.5 text-xs bg-green-600 hover:bg-green-500 text-white rounded-lg transition-colors"
              >
                <FileSpreadsheet size={12} />
                导出校验结果
              </button>
            </>
          )}
          {hasNoErrors && (
            <button
              onClick={handleForceExport}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium bg-yellow-500 hover:bg-yellow-400 text-black rounded-lg transition-colors"
            >
              <CheckCircle2 size={14} />
              导出 Excel
            </button>
          )}
        </div>
      </div>

      {/* 导出文件名 */}
      <div className="flex items-center gap-2 mb-4">
        <label className="text-gray-400 text-xs whitespace-nowrap">导出文件名</label>
        <input
          type="text"
          value={exportFileName}
          onChange={(e) => onExportFileNameChange?.(e.target.value.trim() || '电力拉线表')}
          className="bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-white text-xs w-48 focus:border-blue-500 focus:outline-none"
          placeholder="电力拉线表"
        />
      </div>

      {hasNoErrors ? (
        <div className="text-center py-6">
          <CheckCircle2 className="text-green-400 mx-auto mb-2" size={36} />
          <p className="text-white">所有线缆芯数校验通过，可直接导出</p>
        </div>
      ) : (
        <>
          {/* 错误类别细分标签 */}
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {CATEGORY_ORDER.filter(cat => (categoryCounts.get(cat) ?? 0) > 0).map(cat => {
              const cfg = CATEGORY_CONFIG[cat];
              const count = categoryCounts.get(cat) ?? 0;
              const isActive = activeFilterCategory === cat;
              return (
                <button
                  key={cat}
                  onClick={() => handleCategoryFilter(cat)}
                  className={`
                    flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-lg border cursor-pointer transition-all
                    ${isActive
                      ? 'ring-1 ' + (cfg.level === 'error' ? 'ring-red-500/50 bg-red-500/20' : 'ring-yellow-500/50 bg-yellow-500/20')
                      : cfg.badgeClass
                    }
                  `}
                  title={isActive ? `点击显示全部` : `点击仅显示「${cfg.label}」`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass}`} />
                  <span>{cfg.label}</span>
                  <span className={`font-mono ${cfg.level === 'error' ? 'text-red-300' : 'text-yellow-300'}`}>{count}</span>
                </button>
              );
            })}
            {/* 显示全部按钮（仅在有激活筛选时显示） */}
            {activeFilterCategory && (
              <button
                onClick={() => handleCategoryFilter(activeFilterCategory)}
                className="flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-gray-600 text-gray-400 hover:text-white hover:border-gray-500 transition-all cursor-pointer"
              >
                显示全部
              </button>
            )}
          </div>

          {hasBlockingErrors && (
            <div className="mb-3 flex items-center gap-2 text-xs text-red-400 bg-red-500/10 rounded-lg px-3 py-2">
              <AlertTriangle size={14} className="flex-shrink-0" />
              <span>存在线型为空的条目，必须补充线型后才能导出。请在「修正后线型」列填入线型后点击「应用修正并重新校验」。</span>
            </div>
          )}
          <div className="mb-3 text-xs text-gray-400">
            点击上方类别标签可快速筛选。在「修正后线型」列中编辑后复制，再选中多行粘贴即可批量修正。
            <span className="text-blue-400 ml-1">蓝色P数</span>=可修改（相数不匹配时）。
            跳过校验导出时，以线型为准，忽略P/RST不符合项。
          </div>
          <div ref={containerRef} className="overflow-hidden rounded-lg border border-gray-600 relative">
            <HotTable
              ref={hotRef}
              data={tableData}
              colHeaders={COL_HEADERS}
              colWidths={COL_WIDTHS}
              height={tableHeight}
              rowHeaders={true}
              stretchH="all"
              licenseKey="non-commercial-and-evaluation"
              contextMenu={false}
              copyPaste={true}
              manualColumnResize={true}
              manualRowResize={true}
              filters={true}
              dropdownMenu={true}
              multiColumnSorting={true}
              language="zh-CN"
              cells={cells}
              className="!text-xs"
            />
            {/* 底部拖拽调整大小手柄 */}
            <div
              className="absolute bottom-0 left-0 right-0 h-2 cursor-ns-resize hover:bg-blue-500/30 active:bg-blue-500/50 transition-colors rounded-b-lg"
              onMouseDown={startResize}
            />
          </div>
        </>
      )}

      {/* 校验规则弹窗 */}
      <RulesModal open={showRules} onClose={() => setShowRules(false)} />
    </div>
  );
};
