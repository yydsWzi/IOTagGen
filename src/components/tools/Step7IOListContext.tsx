import React, { useState } from 'react';
import * as XLSX from 'xlsx-js-style';
import { FileSpreadsheet } from 'lucide-react';
import {
  IO_WORKBOOK_TEMPLATE,
  normalizeCabinetName,
} from '../../export/template/WorkbookTemplateContract';
import { parseConfigFromSheet, parseConfigSheet } from '../../export/tools/IOSheetParser';
import { restoreImportedStrikethrough } from '../../export/tools/ExcelCellUtils';
import { BusyInteractionGuard, waitForBusyGuardPaint } from '../BusyInteractionGuard';

export interface Step7IOPLCOption {
  label: string;
  cabinetNames: string[];
}

export interface Step7IOListSelection {
  options: Step7IOPLCOption[];
  selectedIndex: number;
  error?: string;
  loading?: boolean;
}

export function getStep7IOPLCOptions(workbook: XLSX.WorkBook): Step7IOPLCOption[] {
  const parsed = parseConfigFromSheet(workbook) ?? parseConfigSheet(workbook, { DI: 0, DO: 0, AI: 0, AO: 0 });
  if (!parsed?.plcs?.length) {
    const sheets = workbook.SheetNames.filter((name) =>
      !IO_WORKBOOK_TEMPLATE.fixedSheets.includes(name as typeof IO_WORKBOOK_TEMPLATE.fixedSheets[number]),
    );
    return [{ label: '默认 PLC（未识别 Config）', cabinetNames: sheets }];
  }

  const seen = new Map<string, string>();
  const options = parsed.plcs.map((plc, index) => {
    const cabinetNames = plc.cabinets.map((cabinet) => cabinet.name);
    for (const cabinet of cabinetNames) {
      const key = normalizeCabinetName(cabinet);
      const existing = seen.get(key);
      if (existing) {
        throw new Error(`Config 中盘柜“${cabinet}”同时归属于多个 PLC（${existing} 与 PLC ${index + 1}），无法安全筛选`);
      }
      seen.set(key, `PLC ${index + 1}`);
    }
    const model = plc.plcInfo.plcModel.trim();
    return {
      label: `PLC ${index + 1}${model ? `：${model}` : ''}（${cabinetNames.length} 个盘柜）`,
      cabinetNames,
    };
  });
  return options.length ? options : [{ label: '默认 PLC（未识别 Config）', cabinetNames: workbook.SheetNames }];
}

export function getStep7IOAllowedSheets(
  workbook: XLSX.WorkBook,
  selection: Step7IOListSelection,
): Set<string> {
  const option = selection.options[selection.selectedIndex];
  if (!option) throw new Error('请选择 IO-List 对应的 PLC');
  const expected = new Set(option.cabinetNames.map((name) => normalizeCabinetName(name)));
  const allCabinets = new Set(selection.options.flatMap((item) => item.cabinetNames.map(normalizeCabinetName)));
  const matched = workbook.SheetNames.filter((sheetName) => {
    if (IO_WORKBOOK_TEMPLATE.fixedSheets.includes(sheetName as typeof IO_WORKBOOK_TEMPLATE.fixedSheets[number])) return false;
    const exact = normalizeCabinetName(sheetName);
    if (allCabinets.has(exact)) return expected.has(exact);
    const withoutSuffix = sheetName.replace(/_io$/i, '');
    return expected.has(normalizeCabinetName(withoutSuffix));
  });
  if (!matched.length) throw new Error(`所选 PLC“${option.label}”未找到对应的盘柜工作表`);
  return new Set(matched);
}

interface Step7IOListPickerProps {
  inputRef: React.RefObject<HTMLInputElement | null>;
  selection: Step7IOListSelection;
  onSelectionChange: (selection: Step7IOListSelection) => void;
  onWorkbookChange?: (workbook: XLSX.WorkBook | null) => void;
  disabled?: boolean;
  hideLabel?: boolean;
}

export const Step7IOListPicker: React.FC<Step7IOListPickerProps> = ({ inputRef, selection, onSelectionChange, onWorkbookChange, disabled = false, hideLabel = false }) => {
  const [busy, setBusy] = useState(false);

  const handleChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    onWorkbookChange?.(null);
    onSelectionChange({ options: [], selectedIndex: -1, loading: true });
    setBusy(true);
    try {
      await waitForBusyGuardPaint();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellStyles: true, bookFiles: true });
      restoreImportedStrikethrough(workbook);
      const options = getStep7IOPLCOptions(workbook);
      onWorkbookChange?.(workbook);
      onSelectionChange({ options, selectedIndex: options.length > 1 ? -1 : 0 });
    } catch (error) {
      onSelectionChange({ options: [], selectedIndex: 0, error: error instanceof Error ? error.message : 'IO-List PLC 识别失败' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <BusyInteractionGuard active={busy} />
      {!hideLabel && <label className="flex items-center gap-1.5 text-sm text-gray-300"><FileSpreadsheet size={16} className="text-orange-400" />IO-List Excel</label>}
      <input ref={inputRef} disabled={disabled || busy} aria-label="IO-List Excel" onChange={(event) => void handleChange(event)} type="file" accept=".xlsx,.xls" className="block w-full text-sm text-gray-300 file:mr-3 file:py-2 file:px-3 file:rounded file:border-0 file:bg-orange-500 file:text-white disabled:opacity-50" />
      {busy && <p className="text-xs text-gray-400">正在识别 Config 和 PLC 盘柜…</p>}
      {selection.error && <p className="text-xs text-red-300 whitespace-pre-wrap">{selection.error}</p>}
      {!selection.error && selection.options.length === 1 && <p className="text-xs text-emerald-300">已自动选择：{selection.options[0].label}</p>}
      {!selection.error && selection.options.length > 1 && (
        <label className="flex items-center gap-2 text-xs text-amber-200">
          <span className="whitespace-nowrap">选择 PLC</span>
          <select
            value={selection.selectedIndex}
            onChange={(event) => onSelectionChange({ ...selection, selectedIndex: Number(event.target.value) })}
            className="min-w-0 flex-1 bg-gray-900 border border-amber-500/50 rounded px-2 py-1.5 text-white"
          >
            <option value={-1}>请选择 PLC</option>
            {selection.options.map((option, index) => <option key={`${option.label}-${index}`} value={index}>{option.label}</option>)}
          </select>
        </label>
      )}
    </div>
  );
};
