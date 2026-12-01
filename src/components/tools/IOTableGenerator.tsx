/**
 * IO点位表格生成器
 * 
 * 使用流程：
 * 1. 在左侧 Handsontable 表格中粘贴/输入数据（支持多列）
 * 2. 选择规则配置（预设点位映射规则）
 * 3. 右侧自动生成带格式的HTML表格
 * 4. 点击复制按钮，直接粘贴到外部Excel中保留格式
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { HotTable } from '@handsontable/react';
import { registerAllModules } from 'handsontable/registry';
import { Clipboard, Trash2, ChevronDown, Play } from 'lucide-react';
import 'handsontable/styles/handsontable.min.css';

// 注册所有 Handsontable 模块
registerAllModules();

// ─── 规则定义 ───────────────────────────────────────────────

interface RuleConfig {
  id: string;
  name: string;
  description: string;
  /** 输入表格列数 */
  inputCols: number[];
  /** 输入表格列标题 */
  inputColHeaders: string[];
  /** 生成表格的列定义 */
  columns: string[];
  /** 根据输入行数据（数组形式），生成该行的各列内容 */
  generate: (inputRow: string[]) => string[];
}

const RULE_CONFIGS: RuleConfig[] = [
  {
    id: 'valve-io',
    name: '阀门IO点位',
    description: '输入设备名，生成DI/DO点位',
    inputCols: [1],
    inputColHeaders: ['设备名称'],
    columns: ['设备名', 'DI点位', 'DI注释', 'DO点位', 'DO注释'],
    generate: (row) => {
      const name = (row[0] || '').trim();
      if (!name) return ['', '', '', '', ''];
      return [name, `${name}_DI`, `${name}_DI_注释`, `${name}_DO`, `${name}_DO_注释`];
    },
  },
  {
    id: 'simple-tag',
    name: '简单点位',
    description: '输入名称，生成点位名称+注释',
    inputCols: [1],
    inputColHeaders: ['点位名称'],
    columns: ['点位名称', '注释'],
    generate: (row) => {
      const name = (row[0] || '').trim();
      if (!name) return ['', ''];
      return [name, `${name}_注释`];
    },
  },
  {
    id: 'ai-tag',
    name: '模拟量点位',
    description: '生成AI点位表格（含量程）',
    inputCols: [1],
    inputColHeaders: ['设备名称'],
    columns: ['设备名', 'AI点位', 'AI注释', '量程下限', '量程上限', '单位'],
    generate: (row) => {
      const name = (row[0] || '').trim();
      if (!name) return ['', '', '', '', '', ''];
      return [name, `${name}_AI`, `${name}_AI_注释`, '0', '100', ''];
    },
  },
  {
    id: 'passthrough',
    name: '直接映射',
    description: '输入多列数据，原样输出到右侧表格',
    inputCols: [3],
    inputColHeaders: ['列1', '列2', '列3'],
    columns: ['列1', '列2', '列3'],
    generate: (row) => {
      const colCount = 3;
      const result: string[] = [];
      for (let i = 0; i < colCount; i++) {
        result.push((row[i] || '').toString().trim());
      }
      return result;
    },
  },
];

// ─── 辅助函数 ───────────────────────────────────────────────

/** 从 Handsontable 数据源中提取有效行（至少第一列非空） */
function extractValidRows(data: (string | null | undefined)[][]): string[][] {
  return data
    .map(row => row.map(cell => (cell ?? '').toString()))
    .filter(row => row.some(cell => cell.trim() !== ''));
}

// ─── 主组件 ───────────────────────────────────────────────

export const IOTableGenerator = () => {
  const [selectedRuleId, setSelectedRuleId] = useState('valve-io');
  const [copySuccess, setCopySuccess] = useState(false);
  const [inputData, setInputData] = useState<(string | null)[][]>([
    [null], [null], [null], [null], [null],
    [null], [null], [null], [null], [null],
  ]);
  const outputTableRef = useRef<HTMLTableElement>(null);
  const hotTableRef = useRef<any>(null);

  const selectedRule = RULE_CONFIGS.find(r => r.id === selectedRuleId) || RULE_CONFIGS[0];

  // 获取有效输入行
  const validRows = extractValidRows(inputData);

  // 生成输出表格数据
  const outputData = validRows.map(row => selectedRule.generate(row));

  // 切换规则时，调整输入表格列数
  const handleRuleChange = useCallback((newRuleId: string) => {
    setSelectedRuleId(newRuleId);
    const newRule = RULE_CONFIGS.find(r => r.id === newRuleId);
    if (!newRule) return;
    const colCount = newRule.inputCols[0] || 1;
    setInputData(prev => {
      return prev.map(row => {
        const newRow: (string | null)[] = [];
        for (let i = 0; i < colCount; i++) {
          newRow.push(row[i] ?? null);
        }
        return newRow;
      });
    });
  }, []);

  // 复制输出表格到剪贴板
  const handleCopy = useCallback(async () => {
    const table = outputTableRef.current;
    if (!table) return;

    try {
      const htmlContent = table.outerHTML;
      const blob = new Blob([htmlContent], { type: 'text/html' });
      const textBlob = new Blob([table.innerText], { type: 'text/plain' });

      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': blob,
          'text/plain': textBlob,
        }),
      ]);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    } catch {
      // 降级方案
      try {
        const range = document.createRange();
        range.selectNodeContents(table);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.execCommand('copy');
        selection?.removeAllRanges();
        setCopySuccess(true);
        setTimeout(() => setCopySuccess(false), 2000);
      } catch {
        alert('复制失败，请手动选中输出表格后 Ctrl+C 复制');
      }
    }
  }, []);

  // 清空输入
  const handleClear = useCallback(() => {
    const colCount = selectedRule.inputCols[0] || 1;
    const emptyRow: (string | null)[] = Array(colCount).fill(null);
    setInputData(Array(10).fill(null).map(() => [...emptyRow]));
    hotTableRef.current?.hotInstance?.loadData(
      Array(10).fill(null).map(() => [...emptyRow])
    );
  }, [selectedRule]);

  return (
    <div className="space-y-4">
      {/* 顶部工具栏 */}
      <div className="flex items-center gap-3 flex-wrap">
        <label className="text-gray-300 text-sm flex-shrink-0">生成规则：</label>
        <div className="relative flex-1 min-w-[200px]">
          <select
            value={selectedRuleId}
            onChange={(e) => handleRuleChange(e.target.value)}
            className="w-full bg-gray-700 text-white px-3 py-2 rounded-lg border border-gray-600 focus:border-orange-500 focus:outline-none text-sm appearance-none pr-8"
          >
            {RULE_CONFIGS.map(rule => (
              <option key={rule.id} value={rule.id}>
                {rule.name} — {rule.description}
              </option>
            ))}
          </select>
          <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16} />
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <span className="text-gray-500 text-xs">有效数据：{validRows.length} 行</span>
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

      {/* 工作区：左侧输入表格 + 右侧输出表格 */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* 左侧：Handsontable 输入区 */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-orange-500" />
            <label className="text-gray-300 text-sm font-medium">
              输入数据（支持从 Excel 直接粘贴多列数据）
            </label>
          </div>
          <div className="rounded-lg overflow-hidden border border-gray-600">
            <HotTable
              ref={hotTableRef}
              data={inputData}
              colHeaders={selectedRule.inputColHeaders}
              width="100%"
              height={320}
              rowHeaders={true}
              stretchH="all"
              manualColumnResize={true}
              contextMenu={true}
              language="zh-CN"
              copyPaste={true}
              undo={true}
              licenseKey="non-commercial-and-evaluation"
              className="!bg-gray-800 [&_.handsontable]:!bg-gray-800 [&_td]:!bg-gray-700 [&_th]:!bg-gray-600 [&_.htDimmed]:!text-gray-400 [&_.current-row_0>td]:!bg-gray-600/50 [&_.current-col_0>td]:!bg-gray-600/50 [&_.htCore]:!text-white [&_.htCore]:!text-sm"
              afterChange={(changes) => {
                if (changes) {
                  setInputData(hotTableRef.current?.hotInstance?.getData() as (string | null)[][]);
                }
              }}
            />
          </div>
          <p className="text-gray-600 text-xs">
            点击单元格输入，或从 Excel 复制后直接粘贴（支持多列数据）
          </p>
        </div>

        {/* 右侧：输出预览表格 */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-green-500" />
            <label className="text-gray-300 text-sm font-medium">生成结果预览</label>
          </div>
          <div className="bg-white rounded-lg overflow-auto max-h-[340px]">
            {validRows.length > 0 ? (
              <table
                ref={outputTableRef}
                style={{ borderCollapse: 'collapse', width: '100%', fontSize: '12px', fontFamily: 'Arial, sans-serif' }}
              >
                <thead>
                  <tr>
                    {selectedRule.columns.map((col, i) => (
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
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {outputData.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td
                          key={cellIndex}
                          style={{
                            border: '1px solid #000',
                            padding: '3px 8px',
                            textAlign: cellIndex === 0 ? 'left' : 'center',
                            backgroundColor: rowIndex % 2 === 0 ? '#FFF' : '#EDF2F7',
                          }}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="flex flex-col items-center justify-center h-32 text-gray-400 text-sm gap-2">
                <Play size={20} className="opacity-30" />
                <span>在左侧输入数据后自动生成</span>
              </div>
            )}
          </div>
          <p className="text-gray-600 text-xs">
            {validRows.length > 0
              ? `共 ${validRows.length} 行 × ${selectedRule.columns.length} 列，点击"复制结果表格"粘贴到 Excel`
              : '结果将在此处实时预览'}
          </p>
        </div>
      </div>
    </div>
  );
};
