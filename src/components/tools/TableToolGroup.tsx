/**
 * 表格工具组
 *
 * 包含两个表格工具：
 * - 工具1：行合并表格生成器（输入数据 → 选择合并行数 → 生成合并单元格表格）
 * - 工具2：公式生成器（引用单元格 + 后缀文本 → 生成 Excel 公式）
 */

import { useState } from 'react';
import { SessionPanel } from '../SessionPanel';
import { TableProperties, FunctionSquare } from 'lucide-react';
import { MergeRowTool } from './MergeRowTool';
import { FormulaGeneratorTool } from './FormulaGeneratorTool';

type SubToolId = 'merge-row' | 'formula-gen';

interface SubToolTab {
  id: SubToolId;
  icon: React.ElementType;
  label: string;
  description: string;
}

const SUB_TOOLS: SubToolTab[] = [
  { id: 'merge-row', icon: TableProperties, label: '行合并表格', description: '数据合并为多行单元格' },
  { id: 'formula-gen', icon: FunctionSquare, label: '后缀公式生成', description: '生成引用单元格+后缀拼接公式' },
];

export const TableToolGroup = () => {
  const [activeSubTool, setActiveSubTool] = useState<SubToolId>('merge-row');

  const renderSubTool = (id: SubToolId) => {
    switch (id) {
      case 'merge-row':
        return <MergeRowTool />;
      case 'formula-gen':
        return <FormulaGeneratorTool />;
    }
  };

  return (
    <div className="space-y-4">
      {/* 子工具切换标签 */}
      <div className="flex gap-1 bg-gray-700/50 rounded-lg p-1">
        {SUB_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeSubTool === tool.id;
          return (
            <button
              key={tool.id}
              onClick={() => setActiveSubTool(tool.id)}
              className={`flex items-center gap-2 flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-orange-500 text-white'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-gray-600/50'
              }`}
              title={tool.description}
            >
              <Icon size={14} className="flex-shrink-0" />
              <span>{tool.label}</span>
            </button>
          );
        })}
      </div>

      {/* 子工具内容 */}
      {SUB_TOOLS.map(({ id }) => (
        <SessionPanel key={id} active={activeSubTool === id}>{renderSubTool(id)}</SessionPanel>
      ))}
    </div>
  );
};
