/**
 * STEP7 工具
 *
 * 用于处理西门子 STEP7 / TIA Portal 中各种块的生成与编辑任务。
 * 当前包含两大工具组：
 * - DB 工具：数据块相关（IO 注释同步、UDT 生成等）
 * - FC 工具：功能/函数块相关（侦测器、EMO、LAU、GE、VG、PT/HT 网络同步与模板扩展）
 * - 自动组态：生成 STEP7 硬件组态 CFG
 * - PIW符号生成：从 ASC 和 IO-List 生成 PIW 符号表
 *
 * 使用方式：
 * - 主页选择 DB 或 FC 进入对应工具组
 * - 工具组内通过标签栏切换具体子工具
 */

import React, { useEffect, useState } from 'react';
import { Database, Code, ChevronRight, ArrowLeft, TableProperties, Cpu } from 'lucide-react';
import { IOSyncTool } from './IOSyncTool';  // 导入独立的 IO 注释同步子工具
import { DETSyncTool } from './DETSyncTool';
import { UDTSyncTool } from './UDTSyncTool';
import { EMOSyncTool } from './EMOSyncTool';
import { LAUSyncTool } from './LAUSyncTool';
import { GESyncTool } from './GESyncTool';
import { VGSyncTool } from './VGSyncTool';
import { DetectorFCSyncTool } from './DetectorFCSyncTool';
import { PTHTSyncTool } from './PTHTSyncTool';
import { AutoConfigTool } from './AutoConfigTool';
import { Step7PiwSymbolTool } from './Step7PiwSymbolTool';
import { Step7DetailedLog } from './Step7DetailedLog';
import type { Step7LogCategory } from '../../lib/electronExport';

const DB_LOGS: Record<DBSubToolId, [Step7LogCategory, string]> = {
  'io-sync': ['db-io', 'IO 注释同步'], 'det-sync': ['db-det', 'DET 块注释写入'], 'udt-sync': ['db-udt', 'UDT 数据块注释写入'],
};
const FC_LOGS: Record<FCSubToolId, [Step7LogCategory, string]> = {
  'det-sync': ['fc-det', '侦测器处理块'], 'emo-sync': ['fc-emo', 'EMO 处理块'], 'lau-sync': ['fc-lau', 'LAU 处理块'],
  'ge-sync': ['fc-ge', 'GE 处理块'], 'vg-sync': ['fc-vg', 'VG 处理块'], 'pt-ht-sync': ['fc-ptht', 'PT/HT 处理块'],
};

const Step7ToolLogBridge: React.FC<{ category: Step7LogCategory; toolName: string }> = ({ category, toolName }) => {
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (category === 'fc-det') return;
    const root = document.querySelector('[data-step7-log-root]');
    if (!root) return;
    const capture = () => {
      const candidates = [...root.querySelectorAll<HTMLElement>('div')].filter((node) => {
        const classes = node.classList;
        return classes.contains('bg-gray-800') && classes.contains('border-gray-700') && classes.contains('p-3') &&
          (classes.contains('space-y-1') || classes.contains('max-h-60')) && Boolean(node.textContent?.trim());
      });
      const logNode = candidates.sort((a, b) => (a.textContent?.length || 0) - (b.textContent?.length || 0))[0];
      const nextLogs = logNode?.innerText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) || [];
      const errorNode = [...root.querySelectorAll<HTMLElement>('div')].find((node) => node.classList.contains('bg-red-900/30') && node.textContent?.trim());
      const nextError = errorNode?.innerText.trim() || '';
      setLogs((current) => current.join('\n') === nextLogs.join('\n') ? current : nextLogs);
      setError((current) => current === nextError ? current : nextError);
    };
    capture();
    const observer = new MutationObserver(capture);
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true });
    return () => observer.disconnect();
  }, [category, toolName]);
  return <Step7DetailedLog category={category} toolName={toolName} logs={logs} error={error || undefined} />;
};

// ==================== 类型定义 ====================

/** 工具大类：DB 数据块 或 FC 功能块 */
type ToolCategory = 'db' | 'fc' | 'auto-config' | 'piw-symbol';

/** DB 工具组下的子工具 ID */
type DBSubToolId = 'io-sync' | 'det-sync' | 'udt-sync';

/** FC 工具组下的子工具 ID */
type FCSubToolId = 'det-sync' | 'emo-sync' | 'lau-sync' | 'ge-sync' | 'vg-sync' | 'pt-ht-sync';

/** 子工具标签配置 */
interface SubToolTab {
  id: string;
  icon: React.ElementType;
  label: string;
  description: string;
}

// ==================== DB 工具组 ====================

/** DB 子工具列表（可继续扩展） */
const DB_SUB_TOOLS: SubToolTab[] = [
  { id: 'io-sync', icon: TableProperties, label: 'IO 注释同步', description: '从 IO-List 同步 DI/DO 注释' },
  { id: 'det-sync', icon: Database, label: 'DET 块注释写入', description: '从 STEP7 通讯点表写入 DET 结构体注释' },
  { id: 'udt-sync', icon: Database, label: 'UDT 数据块注释写入', description: '从 STEP7 通讯点表写入 UDT 结构体注释' },
  // 未来可添加：{ id: 'udt-gen', icon: ..., label: 'UDT 生成', description: '...' }
];

/**
 * DB 工具组组件
 * 包含返回按钮、子工具标签栏和当前激活子工具的内容区域
 */
const DBToolGroup: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [activeSubTool, setActiveSubTool] = useState<DBSubToolId>('io-sync');

  /** 根据 activeSubTool 渲染对应的子工具组件 */
  const renderSubTool = () => {
    switch (activeSubTool) {
      case 'io-sync':
        return <IOSyncTool />;
      case 'det-sync':
        return <DETSyncTool />;
      case 'udt-sync':
        return <UDTSyncTool />;
      default:
        return <div className="text-gray-400">请选择一个工具</div>;
    }
  };

  return (
    <div className="space-y-4">
      {/* 头部：返回按钮 + 标题 */}
      <div className="flex items-center gap-2">
        <button
          onClick={onBack}
          className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-700 hover:text-white transition-colors"
          aria-label="返回 STEP7 工具"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="flex items-center gap-2">
          <Database size={18} className="text-orange-400" />
          <h3 className="text-base font-semibold text-white">DB 工具</h3>
          <span className="text-xs text-amber-300">源文件必须使用绝对地址格式，不支持符号地址</span>
        </div>
      </div>

      {/* 子工具标签栏 */}
      <div className="flex gap-1 bg-gray-700/50 rounded-lg p-1">
        {DB_SUB_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeSubTool === tool.id;
          return (
            <button
              key={tool.id}
              onClick={() => setActiveSubTool(tool.id as DBSubToolId)}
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

      {/* 子工具内容区域 */}
      <div data-step7-log-root>{renderSubTool()}<Step7ToolLogBridge key={activeSubTool} category={DB_LOGS[activeSubTool][0]} toolName={DB_LOGS[activeSubTool][1]} /></div>
    </div>
  );
};

// ==================== FC 工具组 ====================

/** FC 子工具列表 */
const FC_SUB_TOOLS: SubToolTab[] = [
  { id: 'det-sync', icon: Code, label: '侦测器处理块', description: '根据通讯点表和 IO-List 生成 DET 处理块网络' },
  { id: 'emo-sync', icon: Code, label: 'EMO处理块', description: '根据通讯点表和 IO-List 生成 EMO FC 网络' },
  { id: 'lau-sync', icon: Code, label: 'LAU处理块', description: '根据通讯点表和 IO-List 生成 LAU FC 网络' },
  { id: 'ge-sync', icon: Code, label: 'GE处理块', description: '根据通讯点表和 IO-List 生成 GE、风机、门禁和广播 FC 网络' },
  { id: 'vg-sync', icon: Code, label: 'VG处理块', description: '根据通讯点表和 IO-List 生成 VG/PSG FC 网络' },
  { id: 'pt-ht-sync', icon: Code, label: 'PT/HT处理块', description: '根据通讯点表和 IO-List 生成 PT/HT/TT FC 网络' },
];


/**
 * FC 工具组组件
 * 结构与 DB 工具组一致，按标签切换各类 FC 网络工具
 */
const FCToolGroup: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [activeSubTool, setActiveSubTool] = useState<FCSubToolId>('det-sync');
  const activeTool = FC_SUB_TOOLS.find((tool) => tool.id === activeSubTool);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button
          onClick={onBack}
          className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-700 hover:text-white transition-colors"
          aria-label="返回 STEP7 工具"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="flex items-center gap-2">
          <Code size={18} className="text-orange-400" />
          <h3 className="text-base font-semibold text-white">FC 工具</h3>
          <span className="text-xs text-amber-300">必须使用绝对地址格式的 STL 源文件，不支持符号地址</span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-1 bg-gray-700/50 rounded-lg p-1">
        {FC_SUB_TOOLS.map((tool) => {
          const Icon = tool.icon;
          const isActive = activeSubTool === tool.id;
          return (
            <button
              key={tool.id}
              onClick={() => setActiveSubTool(tool.id as FCSubToolId)}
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

      <div data-step7-log-root>{activeSubTool === 'det-sync'
        ? <DetectorFCSyncTool />
        : activeSubTool === 'emo-sync'
        ? <EMOSyncTool />
        : activeSubTool === 'lau-sync'
          ? <LAUSyncTool />
          : activeSubTool === 'ge-sync'
            ? <GESyncTool />
            : activeSubTool === 'vg-sync'
              ? <VGSyncTool />
              : activeSubTool === 'pt-ht-sync'
                ? <PTHTSyncTool />
                : <div className="flex flex-col items-center justify-center py-16 text-gray-400 space-y-3"><Code size={40} className="opacity-30" /><p>{activeTool?.label || '该工具'}正在开发中。</p></div>}<Step7ToolLogBridge key={activeSubTool} category={FC_LOGS[activeSubTool][0]} toolName={FC_LOGS[activeSubTool][1]} /></div>
    </div>
  );
};

// ==================== 主组件 ====================

/**
 * STEP7 工具主入口
 * 展示 DB / FC 工具大类选择卡片，点击进入对应工具组
 */
export const Step7BlockTool = () => {
  const [category, setCategory] = useState<ToolCategory | null>(null);

  // 已选择 DB 工具组
  if (category === 'db') {
    return (
      <div className="space-y-4 text-white">
        <DBToolGroup onBack={() => setCategory(null)} />
      </div>
    );
  }

  // 已选择 FC 工具组
  if (category === 'fc') {
    return (
      <div className="space-y-4 text-white">
        <FCToolGroup onBack={() => setCategory(null)} />
      </div>
    );
  }

  if (category === 'auto-config') {
    return <AutoConfigTool onBack={() => setCategory(null)} />;
  }
  if (category === 'piw-symbol') {
    return <Step7PiwSymbolTool onBack={() => setCategory(null)} />;
  }

  // 默认主页：显示 DB / FC 入口卡片
  return (
    <div className="space-y-4 text-white">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* DB 工具卡片 */}
        <button
          onClick={() => setCategory('db')}
          className="group p-5 bg-gray-700/30 hover:bg-gray-700/50 border border-gray-700 hover:border-orange-500/50 rounded-lg transition-colors text-left"
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 bg-orange-500/10 rounded-lg">
              <Database size={22} className="text-orange-400" />
            </div>
            <span className="font-semibold text-white">DB 工具</span>
          </div>
          <p className="text-sm text-gray-400">数据块相关功能，如 IO 注释同步、UDT 生成等</p>
          <div className="flex items-center gap-1 mt-4 text-xs text-orange-400">
            进入 <ChevronRight size={14} />
          </div>
        </button>

        {/* FC 工具卡片 */}
        <button
          onClick={() => setCategory('fc')}
          className="group p-5 bg-gray-700/30 hover:bg-gray-700/50 border border-gray-700 hover:border-orange-500/50 rounded-lg transition-colors text-left"
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 bg-orange-500/10 rounded-lg">
              <Code size={22} className="text-orange-400" />
            </div>
            <span className="font-semibold text-white">FC 工具</span>
          </div>
          <p className="text-sm text-gray-400">功能/函数块相关，如逻辑生成、模板复用</p>
          <div className="flex items-center gap-1 mt-4 text-xs text-orange-400">
            进入 <ChevronRight size={14} />
          </div>
        </button>

        <button
          onClick={() => setCategory('auto-config')}
          className="group p-5 bg-gray-700/30 hover:bg-gray-700/50 border border-gray-700 hover:border-orange-500/50 rounded-lg transition-colors text-left"
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 bg-orange-500/10 rounded-lg">
              <Cpu size={22} className="text-orange-400" />
            </div>
            <span className="font-semibold text-white">自动组态</span>
          </div>
          <p className="text-sm text-gray-400">使用内置或上传的模板，批量生成 STEP7 从站及 I/O 模块组态（.cfg）</p>
          <div className="flex items-center gap-1 mt-4 text-xs text-orange-400">
            进入 <ChevronRight size={14} />
          </div>
        </button>
        <button
          onClick={() => setCategory('piw-symbol')}
          className="group p-5 bg-gray-700/30 hover:bg-gray-700/50 border border-gray-700 hover:border-orange-500/50 rounded-lg transition-colors text-left"
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="p-2 bg-orange-500/10 rounded-lg">
              <TableProperties size={22} className="text-orange-400" />
            </div>
            <span className="font-semibold text-white">PIW符号生成</span>
          </div>
          <p className="text-sm text-gray-400">按 IO-List 更新符号注释并导出 PIW 符号表（.asc）</p>
          <div className="flex items-center gap-1 mt-4 text-xs text-orange-400">
            进入 <ChevronRight size={14} />
          </div>
        </button>
      </div>
    </div>
  );
};
