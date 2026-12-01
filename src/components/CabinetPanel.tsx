import { Plus, Trash2, Server, Building2, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Eye, GripVertical, Copy, Scissors, Clipboard } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useConfigStore } from '../store/configStore';
import { CabinetConfig } from '../types';
import { StationPanel } from './StationPanel';

interface CabinetPanelProps {
  onScrollToCabinet?: (plcId: string, cabinetIndex: number) => void;
}

export const CabinetPanel = ({ onScrollToCabinet }: CabinetPanelProps) => {
  const { config, addCabinet, removeCabinet, updateCabinetName, updateCabinetLocation, updateCabinetCPUOnly, isAllCollapsed, setAllCollapsed, moveCabinet, copyCabinet, cutCabinet, pasteCabinet, clipboard } = useConfigStore();
  const { cabinets } = config;
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; cabinetId: string; index: number } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

  const handleAddCabinet = () => {
    addCabinet();
  };

  const handleToggleAll = () => {
    setAllCollapsed(!isAllCollapsed);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggingIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (index !== draggingIndex) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (e: React.DragEvent, toIndex: number) => {
    e.preventDefault();
    if (draggingIndex !== null && draggingIndex !== toIndex) {
      moveCabinet(draggingIndex, toIndex);
    }
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const handleContextMenu = (e: React.MouseEvent, cabinetId: string, index: number) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, cabinetId, index });
  };

  const handleCopy = (cabinetId: string) => {
    copyCabinet(cabinetId);
    setContextMenu(null);
  };

  const handleCut = (cabinetId: string) => {
    cutCabinet(cabinetId);
    setContextMenu(null);
  };

  const handlePaste = (index: number) => {
    pasteCabinet(index);
    setContextMenu(null);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
        setContextMenu(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-orange-400" />
          <h3 className="text-white font-semibold">盘柜管理</h3>
        </div>
        <div className="flex items-center gap-2">
          {cabinets.length > 0 && (
            <button
              onClick={handleToggleAll}
              className="flex items-center gap-1 px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-white rounded-lg text-sm font-medium transition-colors"
              title={isAllCollapsed ? '展开全部' : '折叠全部'}
            >
              {isAllCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              {isAllCollapsed ? '展开全部' : '折叠全部'}
            </button>
          )}
          <button
            onClick={handleAddCabinet}
            className="flex items-center gap-1 px-3 py-1.5 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" />
            添加盘柜
          </button>
        </div>
      </div>

      {cabinets.length === 0 ? (
        <div className="text-center py-8 text-gray-500">
          <Building2 className="w-12 h-12 mx-auto mb-3 opacity-50" />
          <p>暂无盘柜，请点击上方按钮添加</p>
        </div>
      ) : (
        <div className="space-y-4">
          {cabinets.map((cabinet: CabinetConfig, index: number) => (
            <div
              key={cabinet.id}
              className={`transition-all ${draggingIndex === index ? 'opacity-50' : ''} ${dragOverIndex === index ? 'ring-2 ring-orange-500 ring-inset rounded-lg' : ''}`}
            >
              <CabinetItem
                cabinet={cabinet}
                index={index}
                plcId={config.id}
                onRemove={() => removeCabinet(cabinet.id)}
                onUpdateName={(name) => updateCabinetName(cabinet.id, name)}
                onUpdateLocation={(location) => updateCabinetLocation(cabinet.id, location)}
                onUpdateCPUOnly={(isCPUOnly) => updateCabinetCPUOnly(cabinet.id, isCPUOnly)}
                onScrollToPreview={() => onScrollToCabinet?.(config.id, index)}
                isAllCollapsed={isAllCollapsed}
                isDragging={draggingIndex === index}
                isDragOver={dragOverIndex === index}
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={(e) => handleDragOver(e, index)}
                onDrop={(e) => handleDrop(e, index)}
                onDragEnd={handleDragEnd}
                onContextMenu={(e) => handleContextMenu(e, cabinet.id, index)}
              />
            </div>
          ))}
        </div>
      )}

      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed bg-gray-800 border border-gray-600 rounded-lg shadow-xl z-50 py-1 min-w-[120px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button
            onClick={() => handleCopy(contextMenu.cabinetId)}
            className="w-full flex items-center gap-2 px-3 py-2 text-gray-300 hover:bg-gray-700 text-sm transition-colors"
          >
            <Copy className="w-4 h-4" />
            复制
          </button>
          <button
            onClick={() => handleCut(contextMenu.cabinetId)}
            className="w-full flex items-center gap-2 px-3 py-2 text-gray-300 hover:bg-gray-700 text-sm transition-colors"
          >
            <Scissors className="w-4 h-4" />
            剪切
          </button>
          <div className="border-t border-gray-600 my-1" />
          <button
            onClick={() => handlePaste(contextMenu.index)}
            disabled={!clipboard || clipboard.type !== 'cabinet' || clipboard.plcId !== config.id}
            className="w-full flex items-center gap-2 px-3 py-2 text-gray-300 hover:bg-gray-700 text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Clipboard className="w-4 h-4" />
            粘贴
          </button>
        </div>
      )}
    </div>
  );
};

interface CabinetItemProps {
  cabinet: CabinetConfig;
  index: number;
  plcId: string;
  onRemove: () => void;
  onUpdateName: (name: string) => boolean;
  onUpdateLocation: (location: string) => void;
  onUpdateCPUOnly: (isCPUOnly: boolean) => void;
  onScrollToPreview: () => void;
  isAllCollapsed: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}

const CabinetItem = ({ cabinet, index, onRemove, onUpdateName, onUpdateLocation, onUpdateCPUOnly, onScrollToPreview, isAllCollapsed, isDragging, isDragOver, onDragStart, onDragOver, onDrop, onDragEnd, onContextMenu }: CabinetItemProps) => {
  const [isExpanded, setIsExpanded] = useState(true);
  const [nameError, setNameError] = useState('');

  useEffect(() => {
    if (!cabinet.isCPUOnly) {
      setIsExpanded(!isAllCollapsed);
    }
  }, [isAllCollapsed, cabinet.isCPUOnly]);

  useEffect(() => {
    if (cabinet.isCPUOnly) {
      setIsExpanded(false);
    }
  }, [cabinet.isCPUOnly]);

  const handleToggle = () => {
    if (!cabinet.isCPUOnly) {
      setIsExpanded(!isExpanded);
    }
  };

  return (
    <div className={`bg-gray-700 rounded-lg overflow-hidden border ${cabinet.isCPUOnly ? 'border-yellow-500' : 'border-gray-600'} ${isDragging ? 'opacity-50' : ''}`}>
      <div 
        className={`flex items-center justify-between px-4 py-2 bg-gray-750 border-b border-gray-600 ${isDragOver ? 'ring-2 ring-orange-500 ring-inset' : ''}`}
        onContextMenu={onContextMenu}
      >
        <div className="flex items-center gap-2">
          <div 
            draggable
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDrop={onDrop}
            onDragEnd={onDragEnd}
            className="cursor-grab hover:text-gray-300"
          >
            <GripVertical className="w-4 h-4 text-gray-400" />
          </div>
          {!cabinet.isCPUOnly && (
            <button 
              className="p-1 text-gray-400 hover:text-white transition-colors"
              onClick={handleToggle}
            >
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          )}
          <span className={`text-xs px-2 py-1 rounded font-medium ${cabinet.isCPUOnly ? 'bg-yellow-500 text-black' : 'bg-orange-500 text-white'}`}>
            {cabinet.isCPUOnly ? 'CPU' : index}
          </span>
          <input
            type="text"
            value={cabinet.name}
            onChange={(e) => {
              const updated = onUpdateName(e.target.value);
              setNameError(updated ? '' : '所有 PLC 的盘柜名称不能重复');
            }}
            className={`w-64 bg-gray-600 border rounded px-2 py-1 text-white text-sm focus:outline-none ${nameError ? 'border-red-500 focus:border-red-500' : 'border-gray-500 focus:border-orange-500'}`}
            placeholder="输入盘柜名称"
            title={nameError || undefined}
          />
          {nameError && <span className="text-xs text-red-400">{nameError}</span>}
          <input
            type="text"
            value={cabinet.location}
            onChange={(e) => onUpdateLocation(e.target.value)}
            className="w-32 bg-gray-600 border border-gray-500 rounded px-2 py-1 text-white text-sm focus:outline-none focus:border-orange-500"
            placeholder="位置"
          />
          {index === 0 && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={cabinet.isCPUOnly}
                onChange={(e) => { e.stopPropagation(); onUpdateCPUOnly(e.target.checked); }}
                className="w-4 h-4 text-yellow-500 border-gray-500 rounded focus:ring-yellow-500"
              />
              <span className="text-gray-300 text-sm">仅CPU</span>
            </label>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={(e) => { e.stopPropagation(); onScrollToPreview(); }}
            className="p-1.5 text-blue-400 hover:text-blue-300 hover:bg-gray-600 rounded transition-colors"
            title={cabinet.isCPUOnly ? 'CPU盘柜不在预览中显示' : '在预览中定位'}
            disabled={cabinet.isCPUOnly}
          >
            <Eye className="w-4 h-4" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onRemove(); }}
            className="p-1.5 text-red-400 hover:text-red-300 hover:bg-gray-600 rounded transition-colors"
            title="删除盘柜"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
      {isExpanded && !cabinet.isCPUOnly && (
        <StationPanel cabinetId={cabinet.id} cabinetName={cabinet.name} isCPUOnly={cabinet.isCPUOnly} />
      )}
    </div>
  );
};
