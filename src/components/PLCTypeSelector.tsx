import { Cpu, Plus, Trash2, ChevronDown, GripVertical } from 'lucide-react';
import { useState, useEffect, useRef } from 'react';
import { useConfigStore } from '../store/configStore';
import { PLCConfig, SlaveType, type StationProtocol } from '../types';
import { getStationProtocol, STATION_PROTOCOLS } from '../export/tools/StationCommunication';

export const PLCTypeSelector = () => {
  const { config, configs, activeConfigId, setPLCType, setPLCModel, setSlaveType, setStationProtocol, createNewConfig, selectConfig, deleteConfig, reorderConfigs } = useConfigStore();
  const { plcType, plcModel, slaveType } = config;
  const [isPLCListOpen, setIsPLCListOpen] = useState(false);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [plcModelDraft, setPLCModelDraft] = useState(plcModel);
  const isComposingRef = useRef(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const currentPLCIndex = configs.findIndex(c => c.id === activeConfigId) + 1;

  const handleCreatePLC = () => {
    const newName = `PLC${configs.length + 1}`;
    createNewConfig(newName);
    setIsPLCListOpen(false);
  };

  const handleDeletePLC = (plcId: string) => {
    if (configs.length > 1) {
      deleteConfig(plcId);
      setIsPLCListOpen(false);
    }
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
      reorderConfigs(draggingIndex, toIndex);
    }
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggingIndex(null);
    setDragOverIndex(null);
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsPLCListOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (!isComposingRef.current) setPLCModelDraft(plcModel);
  }, [activeConfigId, plcModel]);

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Cpu className="w-5 h-5 text-orange-400" />
          <h3 className="text-white font-semibold">PLC配置</h3>
        </div>
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setIsPLCListOpen(!isPLCListOpen)}
            className="flex items-center gap-1 px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded text-white text-sm"
          >
            <span>PLC {currentPLCIndex}</span>
            <ChevronDown className="w-3 h-3" />
          </button>
          
          {isPLCListOpen && (
            <div className="absolute top-full right-0 mt-1 bg-gray-700 border border-gray-600 rounded-lg shadow-xl z-50 w-80 overflow-hidden">
              <div className="max-h-72 overflow-y-auto">
                {configs.map((plc: PLCConfig, index: number) => (
                  <div
                    key={plc.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, index)}
                    onDragOver={(e) => handleDragOver(e, index)}
                    onDrop={(e) => handleDrop(e, index)}
                    onDragEnd={handleDragEnd}
                    className={`flex items-center justify-between px-4 py-3 cursor-pointer transition-all ${
                      plc.id === activeConfigId ? 'bg-blue-600 text-white' : 'hover:bg-gray-600 text-gray-300'
                    } ${draggingIndex === index ? 'opacity-50' : ''} ${dragOverIndex === index ? 'ring-2 ring-orange-500 ring-inset' : ''}`}
                    onClick={() => {
                      selectConfig(plc.id);
                      setIsPLCListOpen(false);
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <GripVertical className="w-4 h-4 text-gray-400 cursor-grab hover:text-gray-300" />
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <span className="text-xs px-2 py-0.5 rounded bg-blue-500/50 whitespace-nowrap">
                          PLC{index + 1}
                        </span>
                        <span className="text-sm truncate flex-1">{plc.plcModel || '未命名'}</span>
                        <span className={`text-xs px-2 py-0.5 rounded whitespace-nowrap ${
                          plc.plcType === 'siemens' ? 'bg-green-500/50' : 'bg-purple-500/50'
                        }`}>
                          {plc.plcType === 'siemens' ? '西门子' : 'AB'}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeletePLC(plc.id);
                      }}
                      disabled={configs.length <= 1}
                      className="p-1.5 ml-2 hover:bg-red-600 rounded transition-colors disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="p-2 border-t border-gray-600">
                <button
                  onClick={handleCreatePLC}
                  className="w-full flex items-center justify-center gap-1 px-3 py-2 bg-blue-600 hover:bg-blue-700 rounded text-white text-sm font-medium"
                >
                  <Plus className="w-4 h-4" />
                  添加新PLC
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-3 mb-3">
        <button
          onClick={() => setPLCType('siemens')}
          className={`flex-1 py-2 px-4 rounded-lg font-medium transition-all ${
            plcType === 'siemens'
              ? 'bg-green-500 text-white shadow-lg shadow-green-500/30'
              : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
          }`}
        >
          Siemens
        </button>
        <button
          onClick={() => setPLCType('ab')}
          className={`flex-1 py-2 px-4 rounded-lg font-medium transition-all ${
            plcType === 'ab'
              ? 'bg-purple-500 text-white shadow-lg shadow-purple-500/30'
              : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
          }`}
        >
          AB PLC
        </button>
      </div>

      <div>
        <label className="text-gray-400 text-xs block mb-1">PLC名称</label>
        <input
          type="text"
          value={plcModelDraft}
          onChange={(e) => {
            const value = e.target.value;
            setPLCModelDraft(value);
            if (!isComposingRef.current) setPLCModel(value);
          }}
          onCompositionStart={() => { isComposingRef.current = true; }}
          onCompositionEnd={(e) => {
            isComposingRef.current = false;
            const value = e.currentTarget.value;
            setPLCModelDraft(value);
            setPLCModel(value);
          }}
          onBlur={() => {
            if (plcModelDraft !== plcModel) setPLCModel(plcModelDraft);
          }}
          placeholder="输入PLC名称（如：S7-1500-CPU）"
          className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500"
        />
      </div>

      <div className="mt-3">
        <label className="text-gray-400 text-xs block mb-1">从站类型</label>
        <select
          value={slaveType}
          onChange={(e) => setSlaveType(e.target.value as SlaveType)}
          className="w-full bg-gray-700 border border-gray-600 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-orange-500 cursor-pointer"
        >
          {plcType === 'siemens' ? (
            <>
              <option value="ET200SP">ET200SP</option>
              <option value="ET200SP-HA">ET200SP HA</option>
              <option value="ET200M">ET200M (300)</option>
            </>
          ) : (
            <>
              <option value="1756">1756</option>
              <option value="1794">1794</option>
            </>
          )}
        </select>
      </div>

      <div className="mt-3 block text-xs text-gray-400">
        <span id="station-protocol-label">从站通讯协议</span>
        <select aria-labelledby="station-protocol-label" value={getStationProtocol(config)} onChange={(event) => setStationProtocol(event.target.value as StationProtocol)}
          className="mt-1 w-full rounded-lg border border-gray-600 bg-gray-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-orange-500">
          {Object.entries(STATION_PROTOCOLS).filter(([, item]) => item.plcType === plcType).map(([protocol, item]) => (
            <option key={protocol} value={protocol}>{item.name}</option>
          ))}
        </select>
      </div>

      <div className="mt-3 pt-3 border-t border-gray-700">
        <div className="flex items-center justify-between text-xs text-gray-400">
          <span>当前: PLC {currentPLCIndex}</span>
          <span className={`px-2 py-0.5 rounded ${
            plcType === 'siemens' ? 'bg-green-500/20 text-green-400' : 'bg-purple-500/20 text-purple-400'
          }`}>
            {plcType === 'siemens' ? '西门子' : 'AB PLC'}
          </span>
        </div>
      </div>
    </div>
  );
};
