/**
 * 工具2：公式生成器
 *
 * 功能：
 * 1. 输入引用单元格（如 A1）
 * 2. 输入多行后缀文本（每行一个后缀）
 * 3. 自动生成公式：引用单元格&"[对应行文本]"
 *    例如引用 A1，后缀 "开"、"关"、"停"，生成：
 *    =A1&"开"
 *    =A1&"关"
 *    =A1&"停"
 * 4. 支持复制到 Excel
 */

import { useState, useCallback, useRef } from 'react';
import { HotTable } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import { Clipboard, Trash2, FunctionSquare, ChevronDown, Play, Zap } from 'lucide-react';
import 'handsontable/styles/handsontable.min.css';

registerAllModules();

// ─── 预设后缀模板 ───────────────────────────────────────────────

interface SuffixPreset {
  id: string;
  name: string;
  suffixes: string[];
}

const SUFFIX_PRESETS: SuffixPreset[] = [
  { id: 'three-wire', name: '三线制变送器', suffixes: [' 24V', ' 0V', ' +'] },
  { id: 'four-wire', name: '四线制变送器', suffixes: [' 24V', ' 0V', ' +', ' -'] },
  { id: 'two-wire', name: '两线制变送器', suffixes: [' 24V', ' +'] },
  { id: 'analog', name: '纯模拟量', suffixes: [' +', ' -'] },
  { id: 'alarm-2', name: '两点报警灯', suffixes: [' G', ' Y', ' R&BZ'] },
  { id: 'alarm-3', name: '三点报警灯', suffixes: [' G', ' Y', ' R', ' BZ'] },
  { id: '3ph-4w', name: '三相四线', suffixes: [' A', ' B', ' C', ' N'] },
  { id: '3ph-5w', name: '三相五线', suffixes: [' A', ' B', ' C', ' N', ' PE'] },
  { id: '1ph-2w', name: '单相两线', suffixes: [' L', ' N'] },
  { id: '1ph-3w', name: '单相三线', suffixes: [' L', ' N', ' PE'] },
];

// ─── 辅助函数 ───────────────────────────────────────────────

/** 将后缀开头的前导空格/下划线替换为指定分隔符 */
function replaceLeadingSpace(text: string, newSep: string): string {
  let i = 0;
  while (i < text.length && (text[i] === ' ' || text[i] === '_')) i++;
  if (i === 0) return text;
  return newSep.repeat(i) + text.slice(i);
}

/** 提取有效后缀行（保留空格，仅过滤空行） */
function extractValidSuffixes(data: (string | null | undefined)[][]): string[] {
  return data
    .map(row => (row[0] ?? '').toString())
    .filter(cell => cell.length > 0);
}

/**
 * 生成公式：块内每行都引用同一单元格，复制整块到新行时引用自动偏移
 *
 * 原理：
 *   假设引用 B3，生成 3 条后缀，粘贴到 E3:E5
 *   - E3: =INDIRECT("R"&ROW()&"C2",0)&"开"   → ROW()=3 → 引用 B3
 *   - E4: =INDIRECT("R"&ROW()&"C2",0)&"关"   → ROW()=4 → 引用 B4  ← 不对！
 *
 * 实际需求是块内所有行都引用同一个单元格（如 B3），
 * 但复制粘贴到 E6:E8 时应该引用 B6。
 *
 * 方案：用相对引用 + 首行公式中减去块内偏移
 *   E3(第1条): =INDIRECT("R"&(ROW()-0)&"C2",0)&"开"  → ROW()=3 → B3
 *   E4(第2条): =INDIRECT("R"&(ROW()-1)&"C2",0)&"关"  → ROW()=4-1=3 → B3
 *   E5(第3条): =INDIRECT("R"&(ROW()-2)&"C2",0)&"停"  → ROW()=5-2=3 → B3
 *
 * 粘贴到 E6:E8:
 *   E6: ROW()=6-0=6 → B6
 *   E7: ROW()=7-1=6 → B6
 *   E8: ROW()=8-2=6 → B6  ✓
 */

/** 从单元格引用中提取列号（A=1, B=2, ...） */
function colLetterToNumber(col: string): number {
  let num = 0;
  for (let i = 0; i < col.length; i++) {
    num = num * 26 + (col.charCodeAt(i) - 64);
  }
  return num;
}

/** 生成公式 */
function generateFormula(cellRef: string, suffix: string, indexInBlock: number): string {
  const match = cellRef.match(/^([A-Za-z]+)(\d+)$/);
  if (!match) return `=${cellRef}&"${suffix}"`;
  const col = match[1].toUpperCase();
  const colNum = colLetterToNumber(col);
  return `=INDIRECT("R"&(ROW()-${indexInBlock})&"C${colNum}",0)&"${suffix}"`;
}

/** 复制 HTML 表格到剪贴板（仅 tbody 的数据列，跳过第一列行号） */
async function copyTbodyHtml(tbody: HTMLTableSectionElement): Promise<boolean> {
  try {
    // 克隆 tbody，移除每行第一个子元素（行号列）
    const cloned = tbody.cloneNode(true) as HTMLTableSectionElement;
    for (const row of Array.from(cloned.rows)) {
      if (row.firstElementChild) row.removeChild(row.firstElementChild);
    }
    const tempTable = document.createElement('table');
    tempTable.style.borderCollapse = 'collapse';
    tempTable.style.fontSize = '12px';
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

export const FormulaGeneratorTool = () => {
  const [cellRef, setCellRef] = useState('A1');
  const [copySuccess, setCopySuccess] = useState(false);
  const [separator, setSeparator] = useState<' ' | '_'>(' ');
  const [suffixData, setSuffixData] = useState<(string | null)[][]>(
    Array(20).fill(null).map(() => [null])
  );
  const outputTbodyRef = useRef<HTMLTableSectionElement>(null);
  const hotTableRef = useRef<any>(null);

  const validSuffixes = extractValidSuffixes(suffixData);

  // 生成的公式列表（直接使用表格中的后缀文本，分隔符已写入数据中）
  const formulas = validSuffixes.map((suffix, idx) => ({
    suffix,
    formula: generateFormula(cellRef, suffix, idx),
  }));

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

  // 清空
  const handleClear = useCallback(() => {
    const empty = Array(20).fill(null).map(() => [null] as (string | null)[]);
    setSuffixData(empty);
    hotTableRef.current?.hotInstance?.loadData(empty);
  }, []);

  // 应用预设后缀
  const handlePresetSelect = useCallback((presetId: string) => {
    const preset = SUFFIX_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    const newData = preset.suffixes.map(s => [s] as (string | null)[]);
    // 补齐到 20 行
    while (newData.length < 20) {
      newData.push([null] as (string | null)[]);
    }
    setSuffixData(newData);
    hotTableRef.current?.hotInstance?.loadData(newData);
  }, []);

  return (
    <div className="space-y-4">
      {/* 顶部工具栏 */}
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-gray-300 text-sm flex-shrink-0">引用单元格：</label>
        <input
          type="text"
          value={cellRef}
          onChange={(e) => setCellRef(e.target.value.trim())}
          placeholder="如 A1"
          className="w-24 bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm text-center font-mono"
        />
        <div className="relative flex-1 min-w-[160px]">
          <Zap size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-orange-400 pointer-events-none" />
          <select
            onChange={(e) => {
              if (e.target.value) handlePresetSelect(e.target.value);
              e.target.value = '';
            }}
            defaultValue=""
            className="w-full bg-gray-700 text-white pl-7 pr-8 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm appearance-none"
          >
            <option value="" disabled>
              预设后缀模板
            </option>
            {SUFFIX_PRESETS.map(p => (
              <option key={p.id} value={p.id}>
                {p.name}（{p.suffixes.length}项）
              </option>
            ))}
          </select>
          <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={14} />
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <label className="text-gray-400 text-xs flex-shrink-0">分隔符：</label>
          <select
            value={separator}
            onChange={(e) => {
              const newSep = e.target.value as ' ' | '_';
              const newData = suffixData.map(row => {
                const cell = (row[0] ?? '').toString();
                if (!cell) return row;
                return [replaceLeadingSpace(cell, newSep)];
              });
              setSuffixData(newData);
              hotTableRef.current?.hotInstance?.loadData(newData);
              setSeparator(newSep);
            }}
            className="bg-gray-700 text-white px-2 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm appearance-none w-[64px] text-center"
          >
            <option value=" ">空格</option>
            <option value="_">下划线</option>
          </select>
          <span className="text-gray-500 text-xs">
            公式数量：{formulas.length}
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
            disabled={formulas.length === 0}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              copySuccess
                ? 'bg-green-600 text-white'
                : formulas.length === 0
                  ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                  : 'bg-orange-500 text-white hover:bg-orange-600'
            }`}
          >
            <Clipboard size={14} />
            {copySuccess ? '已复制到剪贴板' : '复制公式'}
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
              后缀文本（每行一个，支持从 Excel 粘贴）
            </label>
          </div>
          <div className="rounded-lg overflow-hidden border border-gray-600">
            <HotTable
              ref={hotTableRef}
              data={suffixData}
              colHeaders={['后缀文本']}
              width="100%"
              height={380}
              rowHeaders={true}
              stretchH="all"
              manualColumnResize={true}
              contextMenu={true}
              language="zh-CN"
              copyPaste={true}
              undo={true}
              licenseKey="non-commercial-and-evaluation"
              className="[&_td]:!bg-white [&_td]:!text-black [&_th]:!bg-gray-500 [&_th]:!text-white [&_.htCore]:!text-black [&_.htCore]:!text-sm [&_.current-row_0>td]:!bg-blue-50 [&_.area]:!bg-blue-50"
              afterChange={(changes) => {
                if (changes) {
                  setSuffixData(hotTableRef.current?.hotInstance?.getData() as (string | null)[][]);
                }
              }}
            />
          </div>
          <p className="text-gray-600 text-xs">
            每行输入一个后缀文本。公式使用 INDIRECT+ROW 偏移，块内引用同一单元格，复制整块到新行时引用自动偏移。粘贴位置的首行行号需与引用单元格行号一致（如引用 B3 则粘贴到第 3 行）。
          </p>
        </div>

        {/* 右侧预览 */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-500" />
            <label className="text-gray-300 text-sm font-medium">
              生成公式预览
            </label>
          </div>
          <div className="bg-white rounded-lg overflow-auto max-h-[400px]">
            {formulas.length > 0 ? (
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
                    <th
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
                      公式
                    </th>
                  </tr>
                </thead>
                <tbody ref={outputTbodyRef}>
                  {formulas.map((item, idx) => (
                    <tr key={idx}>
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
                        {idx + 1}
                      </td>
                      <td
                        style={{
                          border: '1px solid #000',
                          padding: '3px 8px',
                          textAlign: 'left',
                          backgroundColor: '#FFFFFF',
                          color: '#000000',
                          fontFamily: 'Consolas, monospace',
                        }}
                      >
                        {item.formula}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="flex flex-col items-center justify-center h-32 text-gray-400 text-sm gap-2">
                <FunctionSquare size={20} className="opacity-30" />
                <span>在左侧输入后缀文本后自动生成公式</span>
              </div>
            )}
          </div>
          <p className="text-gray-600 text-xs">
            {formulas.length > 0
              ? `共 ${formulas.length} 条公式，点击"复制公式"粘贴到 Excel 对应单元格`
              : '结果将在此处实时预览'}
          </p>
        </div>
      </div>
    </div>
  );
};
