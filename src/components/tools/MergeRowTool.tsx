/**
 * 工具1：行合并表格生成器
 *
 * 功能：
 * 1. 输入多列数据（支持从 Excel 粘贴）
 * 2. 选择合并行数（如3行，则每行数据的每个单元格生成3行纵向合并）
 * 3. 输出带格式的 HTML 表格，每列各自独立向下合并，支持复制到 Excel 保留合并格式
 */

import { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useSessionPanelActive } from '../SessionPanel';
import { HotTable } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import { Clipboard, Trash2, ChevronDown, Merge } from 'lucide-react';
import 'handsontable/styles/handsontable.min.css';

registerAllModules();

// ─── 辅助函数 ───────────────────────────────────────────────

/** 提取有效行（至少有一列非空） */
function extractValidRows(data: (string | null | undefined)[][]): string[][] {
  return data
    .map(row => row.map(cell => (cell ?? '').toString().trim()))
    .filter(row => row.some(cell => cell !== ''));
}

/** 获取数据的列数 */
function getColCount(data: string[][]): number {
  return data.reduce((max, row) => Math.max(max, row.length), 0);
}

/** 生成列标题（A, B, C, ... Z, AA, AB ...） */
function getColLabel(index: number): string {
  let label = '';
  let i = index;
  do {
    label = String.fromCharCode(65 + (i % 26)) + label;
    i = Math.floor(i / 26) - 1;
  } while (i >= 0);
  return label;
}

/** 复制 HTML 表格到剪贴板（仅 tbody 的数据列，跳过第一列行号） */
async function copyTbodyHtml(tbody: HTMLTableSectionElement): Promise<boolean> {
  try {
    // 克隆 tbody，移除每行第一个子元素（行号列）
    const cloned = tbody.cloneNode(true) as HTMLTableSectionElement;
    for (const row of Array.from(cloned.rows)) {
      if (row.firstElementChild) row.removeChild(row.firstElementChild);
      for (const cell of Array.from(row.cells)) {
        cell.style.border = '0.5pt solid #000000';
        cell.style.fontSize = '8pt';
      }
    }
    const tempTable = document.createElement('table');
    tempTable.style.borderCollapse = 'collapse';
    tempTable.style.fontSize = '8pt';
    tempTable.style.fontFamily = 'Arial, sans-serif';
    tempTable.appendChild(cloned);
    const htmlContent = tempTable.outerHTML;
    const blob = new Blob([htmlContent], { type: 'text/html' });
    const textBlob = new Blob([cloned.innerText], { type: 'text/plain' });
    await navigator.clipboard.write([
      new ClipboardItem({ 'text/html': blob, 'text/plain': textBlob }),
    ]);
    return true;
  } catch {
    try {
      const range = document.createRange();
      range.selectNodeContents(tbody);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.execCommand('copy');
      selection?.removeAllRanges();
      return true;
    } catch {
      return false;
    }
  }
}

// ─── 主组件 ───────────────────────────────────────────────

export const MergeRowTool = () => {
  const active = useSessionPanelActive();
  const [mergeInputValue, setMergeInputValue] = useState('3');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  // 默认 1 列 × 20 行空数据，粘贴多列时由 Handsontable 自动扩展
  const [inputData, setInputData] = useState<(string | null)[][]>(
    Array(20).fill(null).map(() => [null])
  );
  const outputTbodyRef = useRef<HTMLTableSectionElement>(null);
  const hotTableRef = useRef<any>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);

  // 实际使用的合并行数
  const effectiveMergeRows = Math.max(1, parseInt(mergeInputValue) || 1);
  const validRows = extractValidRows(inputData);
  const colCount = getColCount(validRows);
  const totalOutputRows = validRows.length * effectiveMergeRows;

  // 复制
  const handleCopy = useCallback(async () => {
    const tbody = outputTbodyRef.current;
    if (!tbody) return;
    const ok = await copyTbodyHtml(tbody);
    if (ok) {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } else {
      alert('复制失败，请手动选中输出表格后 Ctrl+C 复制');
    }
  }, []);

  // 清空输入数据（保留合并行数）
  const handleClear = useCallback(() => {
    const empty = Array(20).fill(null).map(() =>
      Array(colCount || 1).fill(null) as (string | null)[]
    );
    setInputData(empty);
    hotTableRef.current?.hotInstance?.loadData(empty);
  }, [colCount]);

  // 合并行数选项
  const mergeOptions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  // 列标题
  const colHeaders = useMemo(() => {
    return Array.from({ length: Math.max(colCount, 1) }, (_, i) => getColLabel(i));
  }, [colCount]);

  return (
    <div className="space-y-4">
      {/* 顶部工具栏 */}
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-gray-300 text-sm flex-shrink-0">合并行数：</label>
        <div ref={anchorRef} className="relative">
          <input
            type="number"
            min={1}
            value={mergeInputValue}
            onChange={(e) => setMergeInputValue(e.target.value)}
            onFocus={(e) => { e.target.select(); setDropdownOpen(true); }}
            onBlur={() => setTimeout(() => setDropdownOpen(false), 150)}
            className="w-[96px] bg-gray-700 text-white px-2 py-2 rounded-l-lg border border-gray-600 border-r-0 focus:border-orange-500 focus:outline-none text-sm text-center pr-7"
            placeholder="行数"
          />
          <button
            type="button"
            onClick={() => setDropdownOpen(prev => !prev)}
            className="absolute right-0 top-0 h-full px-1.5 bg-gray-600 hover:bg-gray-500 border border-gray-600 border-l-0 rounded-r-lg transition-colors"
            title="选择预设行数"
          >
            <ChevronDown size={14} className={`text-gray-300 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
          </button>
          {active && dropdownOpen && anchorRef.current && createPortal(
            <div
              ref={dropdownRef}
              className="bg-gray-700 border border-gray-500 rounded-lg shadow-xl py-1 min-w-[96px]"
              style={{
                position: 'fixed',
                zIndex: 99999,
                top: `${anchorRef.current.getBoundingClientRect().bottom + 4}px`,
                left: `${anchorRef.current.getBoundingClientRect().left}px`,
              }}
            >
              {mergeOptions.map(n => (
                <button
                  key={n}
                  type="button"
                  onMouseDown={(e) => { e.preventDefault(); setMergeInputValue(String(n)); setDropdownOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 text-sm transition-colors ${
                    effectiveMergeRows === n
                      ? 'text-orange-400 bg-orange-500/10'
                      : 'text-gray-300 hover:bg-gray-600'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>,
            document.body
          )}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <span className="text-gray-500 text-xs">
            {validRows.length > 0
              ? `${validRows.length} 行 × ${colCount} 列 → 输出 ${totalOutputRows} 行`
              : '无有效数据'}
          </span>
          <button
            onClick={handleClear}
            className="flex items-center gap-1 px-2.5 py-1.5 text-gray-400 hover:text-red-400 hover:bg-gray-700 rounded-lg transition-colors text-xs"
            title="清空输入"
          >
            <Trash2 size={13} />
            <span>清空</span>
          </button>
          <button
            onClick={handleCopy}
            disabled={validRows.length === 0}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              copySuccess
                ? 'bg-green-600 text-white'
                : validRows.length === 0
                  ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                  : 'bg-orange-500 text-white hover:bg-orange-600'
            }`}
          >
            <Clipboard size={14} />
            {copySuccess ? '已复制到剪贴板' : '复制结果表格'}
          </button>
        </div>
      </div>

      {/* 工作区 */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* 左侧输入 */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-orange-500" />
            <label className="text-gray-300 text-sm font-medium">
              输入数据（支持多列，从 Excel 粘贴）
            </label>
          </div>
          <div className="rounded-lg overflow-hidden border border-gray-600">
            <HotTable
              ref={hotTableRef}
              data={inputData}
              colHeaders={colHeaders}
              width="100%"
              height={380}
              rowHeaders={true}
              manualColumnResize={true}
              contextMenu={true}
              language="zh-CN"
              copyPaste={true}
              undo={true}
              licenseKey="non-commercial-and-evaluation"
              className="[&_td]:!bg-white [&_td]:!text-black [&_th]:!bg-gray-500 [&_th]:!text-white [&_.htCore]:!text-black [&_.htCore]:!text-sm [&_.current-row_0>td]:!bg-blue-50 [&_.area]:!bg-blue-50"
              afterChange={(changes) => {
                if (changes) {
                  setInputData(hotTableRef.current?.hotInstance?.getData() as (string | null)[][]);
                }
              }}
            />
          </div>
          <p className="text-gray-600 text-xs">
            点击单元格输入，或从 Excel 复制后直接粘贴。支持多列数据，每列将独立合并。
          </p>
        </div>

        {/* 右侧预览 */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-500" />
            <label className="text-gray-300 text-sm font-medium">
              生成结果预览（{effectiveMergeRows}行/单元格）
            </label>
          </div>
          <div className="bg-white rounded-lg overflow-auto max-h-[400px]">
            {validRows.length > 0 ? (
              <table
                style={{
                  borderCollapse: 'collapse',
                  width: '100%',
                  fontSize: '12px',
                  fontFamily: 'Arial, sans-serif',
                }}
              >
                <thead>
                  <tr>
                    <th
                      style={{
                        border: '1px solid #000',
                        padding: '4px 6px',
                        backgroundColor: '#1E4D8C',
                        color: '#FFF',
                        fontWeight: 'bold',
                        textAlign: 'center',
                        whiteSpace: 'nowrap',
                        width: '32px',
                      }}
                    >
                      #
                    </th>
                    {colHeaders.map((header, i) => (
                      <th
                        key={i}
                        style={{
                          border: '1px solid #000',
                          padding: '4px 8px',
                          backgroundColor: '#1E4D8C',
                          color: '#FFF',
                          fontWeight: 'bold',
                          textAlign: 'center',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody ref={outputTbodyRef}>
                  {/* 生成 N*effectiveMergeRows 行，每行的每列由 rowSpan 控制 */}
                  {Array.from({ length: totalOutputRows }).map((_, outputRowIdx) => {
                    // 该输出行对应第几条输入数据
                    const inputRowIdx = Math.floor(outputRowIdx / effectiveMergeRows);
                    // 在该输入数据的合并块中的位置（0 = 首行，需要渲染 td + rowSpan）
                    const posInBlock = outputRowIdx % effectiveMergeRows;
                    const rowData = validRows[inputRowIdx] || [];

                    return (
                      <tr key={outputRowIdx}>
                        {/* 行号列（不参与合并，每行独立显示） */}
                        <td
                          style={{
                            border: '1px solid #000',
                            padding: '2px 6px',
                            textAlign: 'center',
                            backgroundColor: '#F5F5F5',
                            color: '#666',
                            fontSize: '11px',
                          }}
                        >
                          {outputRowIdx + 1}
                        </td>
                        {colHeaders.map((_, colIdx) => {
                          // 仅在合并块的首行渲染 <td>
                          if (posInBlock !== 0) return null;
                          return (
                            <td
                              key={colIdx}
                              rowSpan={effectiveMergeRows}
                              style={{
                                border: '1px solid #000',
                                padding: '3px 8px',
                                textAlign: 'center',
                                backgroundColor: '#FFFFFF',
                                color: '#000000',
                                verticalAlign: 'middle',
                              }}
                            >
                              {rowData[colIdx] || ''}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="flex flex-col items-center justify-center h-32 text-gray-400 text-sm gap-2">
                <Merge size={20} className="opacity-30" />
                <span>在左侧输入数据后自动生成</span>
              </div>
            )}
          </div>
          <p className="text-gray-600 text-xs">
            {validRows.length > 0
              ? `共 ${validRows.length} 行 × ${colCount} 列，每列 ${effectiveMergeRows} 行合并，点击"复制结果表格"粘贴到 Excel`
              : '结果将在此处实时预览'}
          </p>
        </div>
      </div>
    </div>
  );
};
