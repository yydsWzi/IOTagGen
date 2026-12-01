import { Plus, Trash2, ArrowUp, ArrowDown, Server, ChevronDown, ChevronUp, GripVertical, Copy, Scissors, Clipboard } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useConfigStore } from '../store/configStore';
import { StationConfig } from '../types';
import { SlotTable } from './SlotTable';

interface StationPanelProps {
  cabinetId: string;
  cabinetName: string;
  isCPUOnly?: boolean;
}

export const StationPanel = ({ cabinetId, isCPUOnly = false }: StationPanelProps) => {
  const { config, addStation, removeStation, moveStationUp, moveStationDown, moveStation, copyStation, cutStation, pasteStation, clipboard, isAllCollapsed } = useConfigStore();
  const cabinet = config.cabinets.find(c => c.id === cabinetId);
  const stations = cabinet?.stations || [];
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; stationId: string; cabinetId: string; index: number } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);

  const getGlobalStationIndex = (localIndex: number): number => {
    let globalIndex = 0;
    let foundCurrentCabinet = false;
    
    for (const cab of config.cabinets) {
      if (cab.id === cabinetId) {
        globalIndex += localIndex;
        foundCurrentCabinet = true;
      } else if (!foundCurrentCabinet) {
        globalIndex += cab.stations.length;
      }
    }
    
    return globalIndex;
  };

  const handleAddStation = () => {
    addStation(cabinetId);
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
      moveStation(cabinetId, draggingIndex, toIndex);
    }
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const handleContextMenu = (e: React.MouseEvent, stationId: string, index: number) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, stationId, cabinetId, index });
  };

  const handleCopy = (cabinetId: string, stationId: string) => {
    copyStation(cabinetId, stationId);
    setContextMenu(null);
  };

  const handleCut = (cabinetId: string, stationId: string) => {
    cutStation(cabinetId, stationId);
    setContextMenu(null);
  };

  const handlePaste = (cabinetId: string, index: number) => {
    pasteStation(cabinetId, index);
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
    <div className="p-4">
      {isCPUOnly ? (
        <div className="text-center py-6 text-yellow-500">
          <Server className="w-10 h-10 mx-auto mb-2 opacity-50" />
          <p className="text-sm">CPU盘柜，禁止添加站点和模块</p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Server className="w-5 h-5 text-blue-400" />
              <h4 className="text-gray-300 font-medium">站点管理</h4>
            </div>
            <button
              onClick={handleAddStation}
              className="flex items-center gap-1 px-3 py-1.5 bg-blue-500 hover:bg-blue-600 text-white rounded-lg text-sm font-medium transition-colors"
            >
              <Plus className="w-4 h-4" />
              添加站点
            </button>
          </div>

          {stations.length === 0 ? (
            <div className="text-center py-6 text-gray-500">
              <Server className="w-10 h-10 mx-auto mb-2 opacity-50" />
              <p className="text-sm">暂无站点，请点击上方按钮添加</p>
            </div>
          ) : (
            <div className="space-y-3">
              {stations.map((station: StationConfig, index: number) => (
                <div
                  key={station.id}
                  className={`transition-all ${draggingIndex === index ? 'opacity-50' : ''}`}
                >
                  <StationItem
                    cabinetId={cabinetId}
                    station={station}
                    index={index}
                    globalIndex={getGlobalStationIndex(index)}
                    total={stations.length}
                    onMoveUp={() => moveStationUp(cabinetId, station.id)}
                    onMoveDown={() => moveStationDown(cabinetId, station.id)}
                    onRemove={() => removeStation(cabinetId, station.id)}
                    isAllCollapsed={isAllCollapsed}
                    isDragging={draggingIndex === index}
                    isDragOver={dragOverIndex === index}
                    onDragStart={(e) => handleDragStart(e, index)}
                    onDragOver={(e) => handleDragOver(e, index)}
                    onDrop={(e) => handleDrop(e, index)}
                    onDragEnd={handleDragEnd}
                    onContextMenu={(e) => handleContextMenu(e, station.id, index)}
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed bg-gray-800 border border-gray-600 rounded-lg shadow-xl z-50 py-1 min-w-[120px]"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button
            onClick={() => handleCopy(contextMenu.cabinetId, contextMenu.stationId)}
            className="w-full flex items-center gap-2 px-3 py-2 text-gray-300 hover:bg-gray-700 text-sm transition-colors"
          >
            <Copy className="w-4 h-4" />
            复制
          </button>
          <button
            onClick={() => handleCut(contextMenu.cabinetId, contextMenu.stationId)}
            className="w-full flex items-center gap-2 px-3 py-2 text-gray-300 hover:bg-gray-700 text-sm transition-colors"
          >
            <Scissors className="w-4 h-4" />
            剪切
          </button>
          <div className="border-t border-gray-600 my-1" />
          <button
            onClick={() => handlePaste(contextMenu.cabinetId, contextMenu.index)}
            disabled={!clipboard || clipboard.type !== 'station' || clipboard.plcId !== config.id}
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

interface StationItemProps {
  cabinetId: string;
  station: StationConfig;
  index: number;
  globalIndex: number;
  total: number;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
  isAllCollapsed: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
}

const StationItem = ({ cabinetId, station, index, globalIndex, total, onMoveUp, onMoveDown, onRemove, isAllCollapsed, isDragging, isDragOver, onDragStart, onDragOver, onDrop, onDragEnd, onContextMenu }: StationItemProps) => {
  const [isExpanded, setIsExpanded] = useState(true);

  useEffect(() => {
    setIsExpanded(!isAllCollapsed);
  }, [isAllCollapsed]);

  const handleToggle = () => {
    setIsExpanded(!isExpanded);
  };

  return (
    <div className={`bg-gray-600 rounded-lg overflow-hidden border border-gray-500 ${isDragging ? 'opacity-50' : ''}`}>
      <div 
        className={`flex items-center justify-between px-3 py-2 bg-gray-650 border-b border-gray-500 ${isDragOver ? 'ring-2 ring-orange-500 ring-inset' : ''}`}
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
          <button 
            className="p-1 text-gray-400 hover:text-white transition-colors"
            onClick={handleToggle}
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          <span className="bg-blue-500 text-white text-xs px-2 py-0.5 rounded font-medium">
            {globalIndex + 1}
          </span>
          <span className="text-gray-200 font-medium">Station#{globalIndex + 1}</span>
          <span className="text-gray-400 text-xs">
            ({station.slots.length}个槽位)
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={(e) => { e.stopPropagation(); onMoveUp(); }}
            disabled={index === 0}
            className="p-1 text-gray-400 hover:text-white hover:bg-gray-500 rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title="上移"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onMoveDown(); }}
            disabled={index === total - 1}
            className="p-1 text-gray-400 hover:text-white hover:bg-gray-500 rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title="下移"
          >
            <ArrowDown className="w-4 h-4" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onRemove(); }}
            className="p-1 text-red-400 hover:text-red-300 hover:bg-gray-500 rounded transition-colors"
            title="删除站点"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
      {isExpanded && (
        <SlotTable cabinetId={cabinetId} stationId={station.id} stationName={station.name} />
      )}
    </div>
  );
};