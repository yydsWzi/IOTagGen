import { useState } from 'react';
import { SessionPanel } from '../SessionPanel';
import { BellRing, Network, ServerCog, Zap } from 'lucide-react';
import { InTouchAlarmConditionTool } from './InTouchAlarmConditionTool';
import { InTouchAlarmGroupTool } from './InTouchAlarmGroupTool';
import { InTouchDriverTool } from './InTouchDriverTool';
import { InTouchPowerListTool } from './InTouchPowerListTool';

type InTouchSubToolId = 'alarm-condition' | 'alarm-groups' | 'driver' | 'power-list';

const SUB_TOOLS = [
  {
    id: 'alarm-condition' as const,
    icon: BellRing,
    label: '动画条件',
    description: '批量生成带预设或自定义后缀的 InTouch 动画条件表达式',
  },
  {
    id: 'alarm-groups' as const,
    icon: Network,
    label: '报警组',
    description: '导入或粘贴 CSV，展示 AlarmGroup 层级关系',
  },
  {
    id: 'driver' as const,
    icon: ServerCog,
    label: '驱动工具',
    description: '提取、同步和转换 SIDIR / OMRONFINS 驱动配置',
  },
  {
    id: 'power-list' as const,
    icon: Zap,
    label: '电力负载 HTML',
    description: '按盘柜负载表生成独立 HTML 和盘柜切换总览页',
  },
];

export const InTouchToolGroup = () => {
  const [activeSubTool, setActiveSubTool] = useState<InTouchSubToolId>('alarm-condition');

  return (
    <div className="space-y-4">
      <div className="flex gap-1 bg-gray-700/50 rounded-lg p-1">
        {SUB_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeSubTool === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => setActiveSubTool(tool.id)}
              title={tool.description}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-orange-500 text-white'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-gray-600/50'
              }`}
            >
              <Icon size={14} />
              {tool.label}
            </button>
          );
        })}
      </div>

      <SessionPanel active={activeSubTool === 'alarm-condition'}><InTouchAlarmConditionTool /></SessionPanel>
      <SessionPanel active={activeSubTool === 'alarm-groups'}><InTouchAlarmGroupTool /></SessionPanel>
      <SessionPanel active={activeSubTool === 'driver'}><InTouchDriverTool /></SessionPanel>
      <SessionPanel active={activeSubTool === 'power-list'}><InTouchPowerListTool /></SessionPanel>
    </div>
  );
};
