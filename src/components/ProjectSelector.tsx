import { useState } from 'react';
import { Folder, Plus, Trash2, Copy, ChevronDown, ChevronUp, Cpu, Radio } from 'lucide-react';
import { useConfigStore } from '../store/configStore';
import { PLCConfig } from '../types';

export const ProjectSelector = () => {
  const store = useConfigStore();
  const { config, configs, activeConfigId, createNewConfig, selectConfig, saveConfigAs, deleteConfig } = store;
  const [isOpen, setIsOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');

  const getPLCInfo = (c: PLCConfig) => {
    const cabinetCount = c.cabinets.length;
    const cpuCabinetCount = c.cabinets.filter(cab => cab.isCPUOnly).length;
    const stationCount = c.cabinets.reduce((sum, cab) => sum + cab.stations.length, 0);
    return { cabinetCount, cpuCabinetCount, stationCount };
  };

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleDateString('zh-CN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleCreateNew = () => {
    if (newProjectName.trim()) {
      createNewConfig(newProjectName.trim());
      setNewProjectName('');
      setIsOpen(false);
    }
  };

  const handleSaveAs = () => {
    if (saveAsName.trim()) {
      saveConfigAs(saveAsName.trim());
      setSaveAsName('');
      setShowSaveAs(false);
      setIsOpen(false);
    }
  };

  const handleDelete = (configId: string) => {
    if (configs && configs.length > 1) {
      deleteConfig(configId);
      setIsOpen(false);
    }
  };

  if (!configs || configs.length === 0) {
    return null;
  }

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg transition-colors min-w-[280px] justify-between"
      >
        <div className="flex items-center gap-2">
          <Cpu className="w-4 h-4 text-blue-400" />
          <span className="truncate">{config.projectName}</span>
          <span className="bg-blue-600 text-white text-xs px-2 py-0.5 rounded-full">
            PLC {configs.findIndex(c => c.id === activeConfigId) + 1}
          </span>
        </div>
        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>

      {isOpen && (
        <div className="absolute top-full left-0 mt-1 bg-gray-800 border border-gray-600 rounded-lg shadow-xl w-80 z-50 overflow-hidden">
          <div className="p-3 border-b border-gray-600">
            <div className="flex items-center justify-between mb-2">
              <span className="text-gray-300 text-sm font-medium">项目列表</span>
              <span className="text-gray-500 text-xs">{configs.length} 个项目</span>
            </div>
            
            <div className="space-y-2">
              {configs.map((c: PLCConfig, index: number) => {
                  const info = getPLCInfo(c);
                  return (
                    <div
                      key={c.id}
                      className={`flex items-center justify-between p-3 rounded-lg cursor-pointer transition-colors ${
                        c.id === activeConfigId
                          ? 'bg-blue-600 text-white'
                          : 'hover:bg-gray-700 text-gray-300'
                      }`}
                      onClick={() => {
                        selectConfig(c.id);
                        setIsOpen(false);
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`p-1.5 rounded-full ${c.id === activeConfigId ? 'bg-blue-500' : 'bg-gray-600'}`}>
                          <Radio className="w-3 h-3" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/50 text-white">
                              PLC{index + 1}
                            </span>
                            <span className="text-sm font-medium truncate">{c.projectName}</span>
                          </div>
                          <div className="flex items-center gap-3 mt-1 text-xs opacity-70">
                            <span>{info.cabinetCount}个盘柜</span>
                            {info.cpuCabinetCount > 0 && (
                              <span className="text-yellow-400">{info.cpuCabinetCount}个CPU盘</span>
                            )}
                            <span>{info.stationCount}个站点</span>
                          </div>
                          <div className="text-xs opacity-50 mt-0.5">{formatDate(c.updatedAt)}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 ml-2">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSaveAsName(c.projectName + '-副本');
                            setShowSaveAs(true);
                          }}
                          className="p-1 hover:bg-gray-600 rounded transition-colors"
                          title="另存为"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(c.id);
                          }}
                          disabled={configs.length <= 1}
                          className="p-1 hover:bg-red-600 rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                          title="删除"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          <div className="p-3 border-b border-gray-600">
            <div className="text-gray-400 text-xs mb-2">添加新PLC</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleCreateNew()}
                className="flex-1 bg-gray-700 border border-gray-600 rounded px-2 py-1 text-white text-sm focus:outline-none focus:border-orange-500"
                placeholder="PLC项目名称"
              />
              <button
                onClick={handleCreateNew}
                disabled={!newProjectName.trim()}
                className="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded transition-colors text-white text-sm font-medium"
                title="创建新PLC"
              >
                <Plus className="w-4 h-4" />
                添加PLC
              </button>
            </div>
          </div>

          {showSaveAs && (
            <div className="p-3 bg-gray-750">
              <div className="text-gray-400 text-xs mb-2">另存为</div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={saveAsName}
                  onChange={(e) => setSaveAsName(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSaveAs()}
                  className="flex-1 bg-gray-700 border border-gray-600 rounded px-2 py-1 text-white text-sm focus:outline-none focus:border-orange-500"
                  placeholder="新项目名称"
                />
                <button
                  onClick={handleSaveAs}
                  disabled={!saveAsName.trim()}
                  className="px-3 py-1 bg-green-600 hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm rounded transition-colors"
                >
                  保存
                </button>
                <button
                  onClick={() => setShowSaveAs(false)}
                  className="px-3 py-1 bg-gray-600 hover:bg-gray-500 text-white text-sm rounded transition-colors"
                >
                  取消
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};