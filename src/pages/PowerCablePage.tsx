/**
 * 电力拉线表页面
 *
 * 功能流程：
 * 1. 导入电力负载表 (Excel，每个 Sheet 一个 Panel)
 * 2. 解析并预览各 Panel 负载设备列表
 * 3. 校验线缆芯数与空开匹配（页面内 Handsontable 可修正）
 * 4. 生成电力拉线表 Excel 并导出
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Zap,
  Upload,
  Trash2,
  FileSpreadsheet,
  AlertCircle,
  CheckCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { applyPowerCableColumn, readPowerCableSource, type PowerCableSourceImport } from '../export/tools/PowerLoadParser';
import { allocatePowerCableSheetNames, exportPowerCableWorkbook } from '../export/tools/PowerCableExporter';
import { validateAllPanels, generateOutputPreview } from '../export/tools/PowerCableValidator';
import type { ValidationResult, OutputPreviewGroup } from '../export/tools/PowerCableValidator';
import { ValidationTable } from '../components/powerCable/ValidationTable';
import { PowerCableColumnDialog } from '../components/powerCable/PowerCableColumnDialog';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../components/BusyInteractionGuard';
import type { PowerCableImportResult, PowerPanelSheet } from '../types/powerCable';
import { beginEvent, describeEventError, recordEvent } from '../lib/appEvents';

// ─── 辅助组件：表格悬停提示 ───────────────────────────────

/** 合并条目悬停提示（表格形式，带列标题） */
function MergeGroupTooltip({ items, visible }: { items: OutputPreviewGroup['items']; visible: boolean }) {
  if (!visible || items.length <= 1) return null;
  return (
    <div className="absolute z-50 left-0 bottom-full mb-2 bg-gray-900 border border-gray-500 rounded-lg shadow-xl p-2 min-w-[380px]">
      <div className="text-gray-400 text-[10px] mb-1">合并条目详情（共 {items.length} 条）</div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-gray-400 border-b border-gray-600">
            <th className="text-left px-1.5 py-1 font-medium">盘柜</th>
            <th className="text-left px-1.5 py-1 font-medium">空开</th>
            <th className="text-left px-1.5 py-1 font-medium">设备</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i} className="border-t border-gray-700/50">
              <td className="px-1.5 py-0.5 text-gray-300">{it.panelName}</td>
              <td className="px-1.5 py-0.5 text-yellow-400 font-mono">{it.breakerName}</td>
              <td className="px-1.5 py-0.5 text-white">{it.device}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── 辅助函数 ─────────────────────────────────────────────

/** 格式化 R/S/T 值：保留一位小数 */
function formatPhaseValue(val: string): string {
  if (!val || !val.trim()) return '-';
  const num = parseFloat(val.trim());
  if (isNaN(num)) return val.trim();
  return num.toFixed(1);
}

// ─── 页面主组件 ─────────────────────────────────────────────

export const PowerCablePage = () => {
  // 导入状态
  const [importResult, setImportResult] = useState<PowerCableImportResult | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [pendingSource, setPendingSource] = useState<PowerCableSourceImport | null>(null);
  const [confirmedSource, setConfirmedSource] = useState<PowerCableSourceImport | null>(null);
  const [confirmedColumn, setConfirmedColumn] = useState<number>();
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 预览解析结果整体折叠（初始折叠）
  const [parseResultCollapsed, setParseResultCollapsed] = useState(true);

  // 展开的 Sheet 预览
  const [expandedSheet, setExpandedSheet] = useState<string | null>(null);

  // 校验状态
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [showValidation, setShowValidation] = useState(false);

  // 输出预览
  const [outputPreview, setOutputPreview] = useState<OutputPreviewGroup[]>([]);
  const [showOutputPreview, setShowOutputPreview] = useState(false);
  const [hoveredGroupIdx, setHoveredGroupIdx] = useState<number | null>(null);

  // 导出文件名（从导入文件名解析，去除日期部分）
  const [exportFileName, setExportFileName] = useState('电力拉线表');

  // 强制导出 ref（传递给 ValidationTable）
  const forceExportRef = useRef<(() => void) | null>(null);

  // 统计
  const totalRows = importResult?.sheets.reduce((sum, s) => sum + s.rows.length, 0) ?? 0;
  const totalWarnings = importResult?.sheets.reduce((sum, s) => sum + s.warnings.length, 0) ?? 0;

  // ─── 从导入文件名解析导出文件名（去除日期及其后的所有内容） ──
  const parseFileName = useCallback((fullName: string) => {
    // 去掉扩展名
    const nameWithoutExt = fullName.replace(/\.(xlsx|xls|csv)$/i, '');
    // 匹配常见日期格式，找到第一个日期出现位置，舍弃日期及其后的所有内容（含版本号等）：
    //   20260726 / 2026-07-26 / 2026.07.26 / 2026/07/26  （年月日，分隔符可无）
    //   2026_0726 / 2026-0726 / 2026.0726                  （年+月日，分隔符为 - . _ /）
    //   20260726_1530 / 2026-07-26_1530                    （含时间 _HHmm）
    //   2026.07                                         （年+月份简写，按需保留）
    const datePattern = /\d{4}[\-/. _]?\d{2}[\-/. _]?\d{2}(_\d{2,4})?|\d{4}[\-/. _]\d{4}(_\d{2,4})?/;
    const match = nameWithoutExt.match(datePattern);
    let cleaned: string;
    if (match && match.index !== undefined) {
      // 截取日期之前的字符串
      cleaned = nameWithoutExt.slice(0, match.index);
    } else {
      // 未匹配到日期，保留去除扩展名后的完整名称
      cleaned = nameWithoutExt;
    }
    // 去除末尾可能残留的分隔符
    cleaned = cleaned.replace(/[\-/. _]+$/, '').trim();
    // 将文件名中的「负载」替换为「拉线」
    cleaned = cleaned.replace(/负载/g, '拉线');
    return cleaned || '电力拉线表';
  }, []);

  // ─── 生成导出文件名（用户名 + _YYYYMMDD_HHmm 后缀） ──
  const buildExportFileName = useCallback((baseName: string) => {
    const now = new Date();
    const date = now.getFullYear().toString() +
      String(now.getMonth() + 1).padStart(2, '0') +
      String(now.getDate()).padStart(2, '0');
    const time = String(now.getHours()).padStart(2, '0') +
      String(now.getMinutes()).padStart(2, '0');
    return `${baseName}_${date}_${time}.xlsx`;
  }, []);

  // ─── 清除导入 ───────────────────────────────────────────
  const handleClearImport = useCallback(() => {
    // 清除后必须撤销校验表暴露的导出回调，避免全局导出再次使用旧负载数据。
    (forceExportRef as any).current = null;
    setImportResult(null);
    setPendingSource(null);
    setConfirmedSource(null);
    setConfirmedColumn(undefined);
    setImportError('');
    setExpandedSheet(null);
    setValidation(null);
    setShowValidation(false);
    setOutputPreview([]);
    setShowOutputPreview(false);
    setExportFileName('电力拉线表');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  // ─── 监听顶部工具栏事件 ───────────────────────────────
  useEffect(() => {
    const handleSaveRequest = () => {
      if (!importResult) {
        alert('当前没有可保存的电力负载数据');
        return;
      }
      // 保存导入结果到 localStorage
      const saveData = importResult.sheets.map(s => ({
        meta: s.meta,
        rows: s.rows,
        warnings: s.warnings,
      }));
      localStorage.setItem('powerCableImport', JSON.stringify({
        fileName: importResult.fileName,
        parsedAt: importResult.parsedAt,
        cableColumn: importResult.cableColumn,
        sheets: saveData,
      }));
      alert('电力负载数据已保存到本地');
    };

    const handleExportRequest = () => {
      if (pendingSource || isImporting) {
        recordEvent('电力拉线表导出请求', 'blocked', '导入解析或线型来源确认尚未结束，已忽略导出请求。', { isImporting, awaitingColumn: Boolean(pendingSource) }, '电力拉线表');
        return;
      }
      if (forceExportRef.current) {
        forceExportRef.current();
      } else if (importResult && importResult.sheets.length > 0) {
        const validSheets = importResult.sheets.filter(s => s.rows.length > 0);
        try {
          const name = buildExportFileName(exportFileName);
          exportPowerCableWorkbook(validSheets, name);
          recordEvent('导出电力拉线表 Excel', 'completed', '全局导出已提交 Excel 下载。', { exportFileName: name,
            panels: validSheets.map(panel => ({ name: panel.meta.panelName, rows: panel.rows.length, sample: panel.rows.slice(0, 3) })) }, '电力拉线表');
        } catch (error) {
          const eventId = recordEvent('导出电力拉线表 Excel', 'failed', error instanceof Error ? error.message : 'Excel 导出失败。',
            { error: describeEventError(error), cableColumn: importResult.cableColumn, panels: validSheets }, '电力拉线表');
          alert(`电力拉线表导出失败：${error instanceof Error ? error.message : String(error)}\n事件编号：${eventId}\n请在“事件记录”查看完整诊断信息。`);
        }
      } else {
        exportPowerCableWorkbook([]);
      }
    };

    const handleResetRequest = () => {
      handleClearImport();
      localStorage.removeItem('powerCableImport');
    };

    window.addEventListener('power-cable-save-request', handleSaveRequest);
    window.addEventListener('power-cable-export-request', handleExportRequest);
    window.addEventListener('power-cable-reset-request', handleResetRequest);

    return () => {
      window.removeEventListener('power-cable-save-request', handleSaveRequest);
      window.removeEventListener('power-cable-export-request', handleExportRequest);
      window.removeEventListener('power-cable-reset-request', handleResetRequest);
    };
  }, [importResult, handleClearImport, exportFileName, buildExportFileName, pendingSource, isImporting]);

  // ─── 文件导入处理 ───────────────────────────────────────
  const handleFileUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    if (!file.name.match(/\.(xlsx|xls|csv)$/i)) {
      alert('请上传 Excel 文件（.xlsx / .xls / .csv）');
      return;
    }

    const event = beginEvent('导入电力负载表', '电力拉线表');
    event.step('文件信息', { name: file.name, bytes: file.size, type: file.type, modified: file.lastModified });
    setIsImporting(true);
    setImportError('');
    try {
      await waitForBusyGuardPaint();
      const source = await readPowerCableSource(file);
      if (!source.sources.some(item => item.sheet.rows.length)) throw new Error('未识别到负载明细。请检查 Name、设备及电流表头。');
      event.step('解析负载表', { sourceName: source.fileName, sheets: source.sources.map(item => ({
        name: item.sourceName, panelName: item.sheet.meta.panelName, meta: item.sheet.meta, rows: item.sheet.rows,
        warnings: item.sheet.warnings, headers: [...item.headers.entries()], columnValues: [...item.columnValues.entries()],
        remarkColumn: item.remarkColumn,
      })), columns: source.columns, suggestedColumn: source.suggestedColumn });
      setPendingSource(source);
      void event.finish('completed', '工作表已解析，请选择线型来源列。', { sheets: source.sources.length, rows: source.sources.reduce((sum, item) => sum + item.sheet.rows.length, 0) });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '解析文件失败，请检查文件格式。');
      void event.finish('failed', err instanceof Error ? err.message : '解析文件失败。', describeEventError(err));
    } finally {
      setIsImporting(false);
    }
  }, []);

  const confirmSource = (column: number) => {
    if (!pendingSource) return;
    const event = beginEvent('确认线型来源列', '电力拉线表');
    const source = pendingSource;
    try {
    const result = applyPowerCableColumn(source, column);
    event.step('选择线型来源', { column, sourceName: source.fileName, cableColumn: result.cableColumn,
      sheets: result.sheets.map(sheet => ({ meta: sheet.meta, rowCount: sheet.rows.length, rows: sheet.rows, warnings: sheet.warnings })) });
    if (pendingSource !== confirmedSource) setExportFileName(parseFileName(result.fileName));
    setConfirmedSource(pendingSource);
    setConfirmedColumn(column);
    setPendingSource(null);
    setImportResult(result);
    setExpandedSheet(null);
    setValidation(null);
    setShowValidation(false);
    setOutputPreview([]);
    setShowOutputPreview(false);

    const firstWithData = result.sheets.find(s => s.rows.length > 0);
    if (firstWithData) setExpandedSheet(firstWithData.meta.panelName);
    void event.finish('completed', `已确认${result.cableColumn?.letter ?? ''}列作为线型来源。共解析 ${result.sheets.length} 个工作表。`, {
      rows: result.sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0),
      column: result.cableColumn, sheets: result.sheets,
    });
    } catch (error) {
      setImportError(error instanceof Error ? error.message : '应用线型来源列失败。');
      void event.finish('failed', error instanceof Error ? error.message : '应用线型来源列失败。', describeEventError(error));
    }
  };

  // ─── 执行校验 ───────────────────────────────────────────
  const handleValidate = useCallback(() => {
    if (!importResult || importResult.sheets.length === 0) return;
    const validSheets = importResult.sheets.filter(s => s.rows.length > 0);
    if (validSheets.length === 0) return;

    const result = validateAllPanels(validSheets);
    setValidation(result);
    setShowValidation(true);

    // 生成输出预览
    const preview = generateOutputPreview(validSheets);
    recordEvent('电力拉线表校验', 'completed', `检查 ${validSheets.length} 个盘柜、${validSheets.reduce((sum, sheet) => sum + sheet.rows.length, 0)} 条负载，发现 ${result.allIssues.length} 项。`, {
      cableColumn: importResult.cableColumn, validation: result, outputPreview: preview, panels: validSheets,
    }, '电力拉线表');
    setOutputPreview(preview);
    setShowOutputPreview(preview.length > 0);
  }, [importResult]);

  // ─── 校验通过/跳过后导出（应用输出预览中的自定义线型） ──
  const handleExportWithPanels = useCallback((panels: PowerPanelSheet[], fileName?: string) => {
    const event = beginEvent('导出电力拉线表 Excel', '电力拉线表');
    const timestamp = Date.now();
    event.step('导出输入', { sourceFile: importResult?.fileName, cableColumn: importResult?.cableColumn,
      panelCount: panels.length, panels, outputPreview, enteredFileName: fileName ?? exportFileName });
    const runExport = (selectedPanels: PowerPanelSheet[], name: string) => {
      try {
        const names = allocatePowerCableSheetNames(selectedPanels);
        const stats = selectedPanels.map(panel => ({ panel: panel.meta.panelName, sheetName: names.get(panel), rows: panel.rows.length,
          blankTypes: panel.rows.filter(row => !row.cableLineType?.trim() && !/SPARE/i.test(row.device)).map(row => ({ breaker: row.name, device: row.device, sourceRow: row.sourceRow })),
        }));
        event.step('工作表生成与名称检查', { panels: stats, outputFileName: name });
        exportPowerCableWorkbook(selectedPanels, name);
        void event.finish('completed', '电力拉线表工作簿已生成并提交 Excel 下载。', {
          exportFileName: name, panels: stats, durationMs: Date.now() - timestamp,
        });
      } catch (error) {
        void event.finish('failed', error instanceof Error ? error.message : '电力拉线表生成或写入 Excel 失败。',
          { error: describeEventError(error), cableColumn: importResult?.cableColumn,
            panels: selectedPanels.map(panel => ({ name: panel.meta.panelName, rows: panel.rows.length, sample: panel.rows.slice(0, 5) })) });
        alert(`电力拉线表导出失败：${error instanceof Error ? error.message : String(error)}\n事件编号：${event.id}\n请在“事件记录”查看完整诊断信息。`);
      }
    };
    // 如果有输出预览且用户修改了线型，将修改写入 panels
    if (outputPreview.length > 0) {
      const overrideMap = new Map<string, string>();
      for (const group of outputPreview) {
        for (const item of group.items) {
          if (group.outputLineType.trim()) {
            overrideMap.set(`${item.panelName}::${item.rowIndex}`, group.outputLineType.trim());
          }
        }
      }

      if (overrideMap.size > 0) {
        const updatedPanels = panels.map(p => ({
          ...p,
          rows: p.rows.map((r, idx) => {
            const key = `${p.meta.panelName}::${idx}`;
            const override = overrideMap.get(key);
            if (override) {
              return { ...r, outputLineTypeOverride: override };
            }
            return r;
          }),
        }));
        runExport(updatedPanels, buildExportFileName(fileName || exportFileName));
        return;
      }
    }
    runExport(panels, buildExportFileName(fileName || exportFileName));
  }, [outputPreview, exportFileName, buildExportFileName, importResult]);

  // ─── 直接导出（不校验） ──────────────────────────────────
  const handleDirectExport = useCallback(() => {
    if (!importResult || importResult.sheets.length === 0) {
      alert('请先导入电力负载表');
      recordEvent('电力拉线表导出请求', 'blocked', '尚未导入负载表。', undefined, '电力拉线表');
      return;
    }
    const validSheets = importResult.sheets.filter(s => s.rows.length > 0);
    if (validSheets.length === 0) {
      alert('未解析到有效数据，请检查负载表格式');
      recordEvent('电力拉线表导出请求', 'blocked', '导入表中没有可导出的设备行。', { sheets: importResult.sheets }, '电力拉线表');
      return;
    }
    handleExportWithPanels(validSheets, exportFileName);
  }, [importResult, exportFileName, handleExportWithPanels]);

  return (
    <div className="p-6 space-y-4">
      <BusyInteractionGuard active={isImporting} />
      {importError && <button type="button" className="rounded bg-red-950 px-3 py-2 text-sm text-red-200" onClick={() => window.dispatchEvent(new Event('open-app-events'))}>查看失败事件记录</button>}
      {pendingSource && <PowerCableColumnDialog source={pendingSource}
        initial={pendingSource === confirmedSource ? confirmedColumn : undefined}
        editing={pendingSource === confirmedSource} onCancel={() => setPendingSource(null)} onConfirm={confirmSource} />}
      {importError && <p role="alert" className="rounded bg-red-900/50 p-3 text-red-200">{importError}</p>}
      {/* 页面标题 */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-yellow-500/10 rounded-lg">
          <Zap className="text-yellow-400" size={24} />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">电力拉线表</h1>
          <p className="text-gray-400 text-sm">导入电力负载表，校验线缆芯数，生成电力拉线表 Excel</p>
        </div>
      </div>

      {/* 步骤 1：导入电力负载表 */}
      <div className="bg-gray-800 rounded-xl border border-gray-700 p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 bg-yellow-500 text-white text-xs font-bold rounded-full flex items-center justify-center">1</span>
            <h2 className="text-white font-semibold">导入电力负载表</h2>
          </div>
          {importResult && (
            <div className="flex items-center gap-4 text-sm">
              {confirmedSource && <button type="button" className="text-orange-300 hover:text-orange-200"
                onClick={() => setPendingSource(confirmedSource)}>重新选择线型列</button>}
              <button type="button" onClick={handleClearImport}
                className="flex items-center gap-1 text-gray-400 hover:text-red-400 transition-colors">
                <Trash2 size={14} />
                清除
              </button>
            </div>
          )}
        </div>

        {!importResult ? (
          <div
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-gray-600 hover:border-yellow-500 rounded-xl p-8 text-center cursor-pointer transition-colors group"
          >
            <Upload className="w-10 h-10 text-gray-500 group-hover:text-yellow-400 mx-auto mb-3 transition-colors" />
            <p className="text-gray-300 text-sm mb-1">
              {isImporting ? '正在解析...' : '点击上传电力负载表'}
            </p>
            <p className="text-gray-500 text-xs">支持 .xlsx / .xls / .csv 格式，每个 Sheet 对应一个配电盘柜</p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* 导入成功信息 */}
            <div className="flex items-center gap-3 bg-gray-700/50 rounded-lg p-3">
              <CheckCircle className="text-green-400" size={18} />
              <div className="flex-1 min-w-0">
                <p className="text-white text-sm truncate">{importResult.fileName}</p>
                <p className="text-gray-400 text-xs">
                  解析完成于 {new Date(importResult.parsedAt).toLocaleTimeString()}
                </p>
                {importResult.cableColumn && <p className="text-gray-300 text-xs">
                  线型来源 {importResult.cableColumn.letter} 列{importResult.cableColumn.header && ` · ${importResult.cableColumn.header}`}
                </p>}
              </div>
              <div className="flex gap-3 text-xs">
                <span className="bg-gray-600 text-gray-300 px-2 py-1 rounded">
                  {importResult.sheets.length} 个盘柜
                </span>
                <span className="bg-gray-600 text-gray-300 px-2 py-1 rounded">
                  {totalRows} 条负载
                </span>
                {totalWarnings > 0 && (
                  <span className="bg-yellow-500/20 text-yellow-400 px-2 py-1 rounded">
                    警告 {totalWarnings}
                  </span>
                )}
              </div>
            </div>

            {/* 警告信息 */}
            {totalWarnings > 0 && (
              <div className="space-y-1">
                {importResult.sheets.flatMap(s =>
                  s.warnings.map((w, i) => (
                    <div key={`${s.meta.panelName}-${i}`} className="flex items-start gap-2 text-yellow-400 text-xs bg-yellow-500/5 rounded px-3 py-1.5">
                      <AlertCircle size={12} className="mt-0.5 flex-shrink-0" />
                      <span>[{s.meta.panelName}] {w}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={handleFileUpload}
          className="hidden"
        />
      </div>

      {/* 步骤 2：预览解析结果 */}
      {importResult && importResult.sheets.length > 0 && (
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-6">
          <button
            onClick={() => setParseResultCollapsed(v => !v)}
            className="w-full flex items-center justify-between mb-0"
          >
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 bg-yellow-500 text-white text-xs font-bold rounded-full flex items-center justify-center">2</span>
              <h2 className="text-white font-semibold">预览解析结果</h2>
              <span className="text-xs text-gray-500">{importResult.sheets.length} 个盘柜，{totalRows} 条负载</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500">点击展开/折叠</span>
              {parseResultCollapsed ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronUp size={14} className="text-gray-400" />}
            </div>
          </button>

          {!parseResultCollapsed && (
          <div className="space-y-2 mt-4">
            {importResult.sheets.map((sheet) => {
              const isExpanded = expandedSheet === sheet.meta.panelName;
              return (
                <div key={sheet.meta.panelName} className="rounded-lg border border-gray-600 overflow-hidden">
                  {/* Sheet 标题栏 */}
                  <button
                    onClick={() => setExpandedSheet(isExpanded ? null : sheet.meta.panelName)}
                    className="w-full flex items-center justify-between px-4 py-3 bg-gray-700 hover:bg-gray-600 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <FileSpreadsheet className="text-yellow-400" size={16} />
                      <span className="text-white text-sm font-medium">{sheet.meta.panelName}</span>
                      {sheet.meta.currentLayout === 'single-current' && <span className="text-yellow-300 text-xs">单列电流</span>}
                      {sheet.meta.powerType && (
                        <span className="text-gray-400 text-xs">({sheet.meta.powerType})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-gray-400 text-xs">{sheet.rows.length} 行</span>
                      {isExpanded ? <ChevronUp size={14} className="text-gray-400" /> : <ChevronDown size={14} className="text-gray-400" />}
                    </div>
                  </button>

                  {/* 展开的数据表 */}
                  {isExpanded && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-gray-700/50 text-gray-300">
                            <th className="px-2 py-1.5 text-left font-medium">行号</th>
                            <th className="px-2 py-1.5 text-left font-medium">Name</th>
                            <th className="px-2 py-1.5 text-left font-medium">P</th>
                            <th className="px-2 py-1.5 text-left font-medium">开关型号</th>
                            <th className="px-2 py-1.5 text-left font-medium">{sheet.meta.currentLayout === 'single-current' ? '电流 (A)' : 'R'}</th>
                            {sheet.meta.currentLayout !== 'single-current' && <>
                              <th className="px-2 py-1.5 text-left font-medium">S</th>
                              <th className="px-2 py-1.5 text-left font-medium">T</th>
                            </>}
                            <th className="px-2 py-1.5 text-left font-medium">设备</th>
                            <th className="px-2 py-1.5 text-left font-medium">线型</th>
                            <th className="px-2 py-1.5 text-left font-medium">备注</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sheet.rows.length === 0 ? (
                            <tr><td colSpan={sheet.meta.currentLayout === 'single-current' ? 8 : 10} className="px-2 py-4 text-center text-gray-500">无数据</td></tr>
                          ) : (
                            sheet.rows.map((row, i) => (
                              <tr key={i} className="border-t border-gray-700 hover:bg-gray-700/30">
                                <td className="px-2 py-1.5 text-gray-500">{row.sourceRow}</td>
                                <td className="px-2 py-1.5 text-yellow-400 font-mono">{row.name}</td>
                                <td className="px-2 py-1.5 text-gray-300">{row.poles ?? '-'}</td>
                                <td className="px-2 py-1.5 text-gray-400 max-w-[120px] truncate" title={row.breakerModel}>{row.breakerModel || '-'}</td>
                                <td className="px-2 py-1.5 text-gray-300">{formatPhaseValue(row.rPhase)}</td>
                                {sheet.meta.currentLayout !== 'single-current' && <>
                                  <td className="px-2 py-1.5 text-gray-300">{formatPhaseValue(row.sPhase)}</td>
                                  <td className="px-2 py-1.5 text-gray-300">{formatPhaseValue(row.tPhase)}</td>
                                </>}
                                <td className="px-2 py-1.5 text-white">{row.device || '-'}</td>
                                <td className="px-2 py-1.5 text-gray-300 max-w-xs truncate" title={row.cableLineType}>{row.cableLineType || '-'}</td>
                                <td className="px-2 py-1.5 text-gray-400 max-w-xs truncate" title={row.remark}>{row.remark || '-'}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {/* 步骤 3：校验并导出 */}
      {importResult && totalRows > 0 && !showValidation && (
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-6">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-6 h-6 bg-yellow-500 text-white text-xs font-bold rounded-full flex items-center justify-center">3</span>
            <h2 className="text-white font-semibold">校验并导出</h2>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <label className="text-gray-400 text-xs whitespace-nowrap">导出文件名</label>
              <input
                type="text"
                value={exportFileName}
                onChange={(e) => setExportFileName(e.target.value.trim() || '电力拉线表')}
                className="bg-gray-700 border border-gray-600 rounded px-2 py-1.5 text-white text-xs w-48 focus:border-blue-500 focus:outline-none"
                placeholder="电力拉线表"
              />
            </div>
            <button
              onClick={handleValidate}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-yellow-500 hover:bg-yellow-400 text-black transition-colors"
            >
              <CheckCircle size={16} />
              校验并导出
            </button>
            <button
              onClick={handleDirectExport}
              className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm text-gray-400 hover:text-white border border-gray-600 hover:border-gray-500 transition-colors"
            >
              跳过校验直接导出
            </button>
          </div>
        </div>
      )}

      {/* 校验结果表格（Handsontable） */}
      {showValidation && validation && importResult && (
        <ValidationTable
          validation={validation}
          panels={importResult.sheets.filter(s => s.rows.length > 0)}
          onConfirm={handleExportWithPanels}
          onRevalidate={(updatedPanels) => {
            const preview = generateOutputPreview(updatedPanels);
            setOutputPreview(preview);
            setShowOutputPreview(preview.length > 0);
          }}
          forceExportRef={forceExportRef}
          exportFileName={exportFileName}
          onExportFileNameChange={setExportFileName}
        />
      )}

      {/* 输出预览：双拼/自动展开条目的输出线型确认 */}
      {showOutputPreview && outputPreview.length > 0 && (
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-6">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-6 h-6 bg-blue-500 text-white text-xs font-bold rounded-full flex items-center justify-center">4</span>
            <h2 className="text-white font-semibold">输出线型预览</h2>
            <span className="text-xs text-gray-500">相同原始线型的条目已合并，鼠标悬停查看详情</span>
          </div>

          <div className="mb-3 text-xs text-gray-400">
            以下条目的输出线型由规则自动生成，请确认。如需自定义格式，可直接在「输出线型」列修改。
            修改后将覆盖导出时的线型文本，但芯数等校验规则保持不变。合并组的修改会同步到该组所有条目。
          </div>

          <div className="relative">
            {/* 悬停提示层（绝对定位，不影响表格布局） */}
            {hoveredGroupIdx !== null && outputPreview[hoveredGroupIdx]?.items.length > 1 && (
              <MergeGroupTooltip items={outputPreview[hoveredGroupIdx].items} visible={true} />
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-gray-700/50 text-gray-300">
                    <th className="px-2 py-1.5 text-left font-medium">盘柜(合并)</th>
                    <th className="px-2 py-1.5 text-left font-medium">空开(合并)</th>
                    <th className="px-2 py-1.5 text-left font-medium">设备(合并)</th>
                    <th className="px-2 py-1.5 text-left font-medium">P数</th>
                    <th className="px-2 py-1.5 text-left font-medium">开关型号</th>
                    <th className="px-2 py-1.5 text-left font-medium">原始线型</th>
                    <th className="px-2 py-1.5 text-left font-medium">展开类型</th>
                    <th className="px-2 py-1.5 text-left font-medium">芯数</th>
                    <th className="px-2 py-1.5 text-left font-medium">合并数量</th>
                    <th className="px-2 py-1.5 text-left font-medium min-w-[200px]">输出线型（可编辑）</th>
                  </tr>
                </thead>
                <tbody>
                  {outputPreview.map((group, groupIdx) => {
                    return (
                      <tr
                        key={groupIdx}
                        className="border-t border-gray-700 hover:bg-gray-700/30"
                        onMouseEnter={() => setHoveredGroupIdx(groupIdx)}
                        onMouseLeave={() => setHoveredGroupIdx(null)}
                      >
                        <td className="px-2 py-1.5 text-gray-400">
                          {group.items.length > 1
                            ? <span className="cursor-help text-blue-400">{group.items[0].panelName} 等{group.items.length}条</span>
                            : group.items[0].panelName
                          }
                        </td>
                        <td className="px-2 py-1.5 text-yellow-400 font-mono">
                          {group.items.length > 1
                            ? <span className="cursor-help text-blue-400">{group.items[0].breakerName} 等{group.items.length}条</span>
                            : group.items[0].breakerName
                          }
                        </td>
                        <td className="px-2 py-1.5 text-white">
                          {group.items.length > 1
                            ? <span className="cursor-help text-blue-400">{group.items[0].device} 等{group.items.length}条</span>
                            : group.items[0].device
                          }
                        </td>
                      <td className="px-2 py-1.5 text-gray-300">{group.poles ?? '-'}</td>
                      <td className="px-2 py-1.5 text-gray-400 max-w-[120px] truncate" title={group.breakerModel}>{group.breakerModel || '-'}</td>
                      <td className="px-2 py-1.5 text-gray-500 max-w-[160px] truncate" title={group.originalLineType}>{group.originalLineType}</td>
                      <td className="px-2 py-1.5">
                        <span className={group.expandType === 'double-splice' ? 'text-blue-400' : 'text-green-400'}>
                          {group.expandType === 'double-splice' ? '双拼展开' : '自动展开'}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-gray-300">{group.totalCores}</td>
                      <td className="px-2 py-1.5 text-gray-400">{group.items.length}</td>
                      <td className="px-2 py-1.5">
                        <textarea
                          value={group.outputLineType.replace(/\+/g, '+\n')}
                          onChange={(e) => {
                            const updated = [...outputPreview];
                            updated[groupIdx] = { ...updated[groupIdx], outputLineType: e.target.value.replace(/\n/g, '') };
                            setOutputPreview(updated);
                          }}
                          rows={2}
                          className="w-full bg-gray-700 border border-gray-600 rounded px-2 py-1 text-white text-xs focus:border-blue-500 focus:outline-none resize-none"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
