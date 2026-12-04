/**
 * @file ValveDeviceModal.tsx
 * @description 阀门设备配置弹窗组件
 */

import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { DeviceTypeConfig, ExtraPoint, PRESET_DEVICE_TYPES } from '../types';

interface ValveDeviceModalProps {
  device: DeviceTypeConfig;
  isOpen: boolean;
  onClose: () => void;
  onSave: (device: DeviceTypeConfig) => void;
}

type PointType = 'DI' | 'DO' | 'AI' | 'AO';

const ValveDeviceModal: React.FC<ValveDeviceModalProps> = ({
  device,
  isOpen,
  onClose,
  onSave,
}) => {
  const [inputValves, setInputValves] = useState(device.inputValves || 0);
  const [outputValves, setOutputValves] = useState(device.outputValves || 0);
  const [configType, setConfigType] = useState<'dry-contact' | 'ethernet'>((device.currentConfigType === 'dry-contact' || device.currentConfigType === 'ethernet') ? device.currentConfigType : 'dry-contact');
  const [diPoints, setDiPoints] = useState(device.diPoints);
  const [doPoints, setDoPoints] = useState(device.doPoints);
  const [aiPoints, setAiPoints] = useState(device.aiPoints);
  const [aoPoints, setAoPoints] = useState(device.aoPoints);
  const [description, setDescription] = useState(device.description || '');
  
  const [drivePressureLow, setDrivePressureLow] = useState(device.drivePressureLow ?? true);
  const [exhaustInsufficient, setExhaustInsufficient] = useState(device.exhaustInsufficient ?? true);
  const [emo, setEmo] = useState(device.emo ?? true);
  const [powerFault, setPowerFault] = useState(device.powerFault ?? true);
  
  // 额外添加的点位 {类型: 点位列表(含名称和注释)}
  const [extraPoints, setExtraPoints] = useState<Record<PointType, ExtraPoint[]>>({
    DI: device.extraDi || [],
    DO: device.extraDo || [],
    AI: device.extraAi || [],
    AO: device.extraAo || [],
  });
  const [selectedPointType, setSelectedPointType] = useState<PointType>('DI');
  const [newPointName, setNewPointName] = useState('');
  const [newPointComment, setNewPointComment] = useState('');
  
  const [ptMode, setPtMode] = useState<'single' | 'mainOnly' | 'allValves'>(device.ptMode || 'single');
  // 仅PT模式（仅VDP/VMP）
  const [onlyPT, setOnlyPT] = useState(device.currentConfigType !== 'ethernet' && (device.onlyPT ?? false));

  const needsValveConfig = ['VDB', 'VMB', 'VDP', 'VMP'].includes(device.name);
  const needsConfigType = ['VDB', 'VMB', 'VDP', 'VMP'].includes(device.name);
  const isPanelDevice = device.name === 'VDP' || device.name === 'VMP';
  const isDryContact = configType === 'dry-contact';

  const baseDiCount = onlyPT ? 0 : ((drivePressureLow ? 1 : 0) + (!isPanelDevice && exhaustInsufficient ? 1 : 0) + (emo ? 1 : 0) + (powerFault ? 1 : 0));
  const totalValves = inputValves + outputValves;
  const totalDiCount = baseDiCount + extraPoints.DI.length + (onlyPT ? 0 : totalValves);

  useEffect(() => {
    if (needsValveConfig) {
      if (isDryContact) {
        let ai = 0;
        switch (ptMode) {
          case 'single': ai = 1; break;
          case 'mainOnly': ai = inputValves; break;
          case 'allValves': ai = totalValves; break;
        }
        setDiPoints(onlyPT ? 0 : baseDiCount + extraPoints.DI.length + totalValves);
        setDoPoints(onlyPT ? 0 : totalValves + extraPoints.DO.length);
        setAiPoints(ai + extraPoints.AI.length);
        setAoPoints(onlyPT ? 0 : extraPoints.AO.length);
      } else {
        setDiPoints(extraPoints.DI.length);
        setDoPoints(totalValves + extraPoints.DO.length);
        setAiPoints(extraPoints.AI.length);
        setAoPoints(extraPoints.AO.length);
      }
    }
  }, [inputValves, outputValves, configType, needsValveConfig, isDryContact, baseDiCount, extraPoints, ptMode, onlyPT]);

  useEffect(() => {
    if (isPanelDevice && needsValveConfig) {
      if (device.name === 'VDP') {
        setInputValves(2);
        setOutputValves(0);
      } else if (device.name === 'VMP') {
        setInputValves(1);
        setOutputValves(0);
      }
    }
  }, [isPanelDevice, needsValveConfig, device.name]);

  // 仅PT切换处理

  const handleSave = () => {
    onSave({
      ...device,
      inputValves: needsValveConfig ? inputValves : undefined,
      outputValves: needsValveConfig ? outputValves : undefined,
      currentConfigType: needsConfigType ? configType : undefined,
      ptMode: isDryContact ? ptMode : undefined,
      onlyPT: isPanelDevice ? isDryContact && onlyPT : undefined,
      drivePressureLow: isDryContact ? drivePressureLow : undefined,
      exhaustInsufficient: isDryContact && !isPanelDevice ? exhaustInsufficient : undefined,
      emo: isDryContact ? emo : undefined,
      powerFault: isDryContact ? powerFault : undefined,
      extraDi: extraPoints.DI,
      extraDo: extraPoints.DO,
      extraAi: extraPoints.AI,
      extraAo: extraPoints.AO,
      diPoints,
      doPoints,
      aiPoints,
      aoPoints,
      description,
    });
    onClose();
  };

  const addPoint = () => {
    if (newPointName.trim() && newPointComment.trim()) {
      setExtraPoints(prev => ({
        ...prev,
        [selectedPointType]: [...prev[selectedPointType], { name: newPointName.trim(), comment: newPointComment.trim() }]
      }));
      setNewPointName('');
      setNewPointComment('');
    }
  };

  const removePoint = (type: PointType, index: number) => {
    setExtraPoints(prev => ({
      ...prev,
      [type]: prev[type].filter((_, i) => i !== index)
    }));
  };

  // 重置函数 - 恢复到设备类型的原始默认值
  const handleReset = () => {
    const presetDevice = PRESET_DEVICE_TYPES.find(p => p.name === device.name) || device;
    
    setDrivePressureLow(presetDevice.drivePressureLow ?? true);
    setExhaustInsufficient(presetDevice.exhaustInsufficient ?? true);
    setEmo(presetDevice.emo ?? true);
    setPowerFault(presetDevice.powerFault ?? true);
    setExtraPoints({ DI: [], DO: [], AI: [], AO: [] });
    setInputValves(presetDevice.inputValves || 0);
    setOutputValves(presetDevice.outputValves || 0);
    setConfigType((presetDevice.currentConfigType === 'dry-contact' || presetDevice.currentConfigType === 'ethernet') ? presetDevice.currentConfigType : 'dry-contact');
    setPtMode(presetDevice.ptMode || 'single');
    setOnlyPT(presetDevice.onlyPT ?? false);
  };

  // 获取点位类型的颜色
  const getPointTypeColor = (type: PointType) => {
    switch (type) {
      case 'DI': return 'bg-yellow-600';
      case 'DO': return 'bg-blue-600';
      case 'AI': return 'bg-purple-600';
      case 'AO': return 'bg-green-600';
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-gray-800 rounded-lg p-5 w-[540px] max-h-[90vh] overflow-y-auto">
        {/* 标题栏 */}
        <div className="flex justify-between items-center mb-4">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold text-white">{device.name} 配置</h2>
            {isPanelDevice && (
              <label className="flex items-center gap-1.5 cursor-pointer bg-gray-700 px-2 py-1 rounded border border-gray-600 hover:border-gray-500">
                <input
                  type="checkbox"
                  checked={onlyPT}
                  disabled={!isDryContact}
                  onChange={(e) => setOnlyPT(e.target.checked)}
                  className="w-3.5 h-3.5 accent-orange-500"
                />
                <span className="text-xs text-gray-300">仅PT</span>
              </label>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleReset}
              className="text-xs text-orange-400 hover:text-orange-300 px-2 py-1"
            >
              重置
            </button>
            <button onClick={onClose} className="text-gray-400 hover:text-white">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 第一行：设备说明 + 配置类型 */}
        <div className="flex gap-4 mb-4">
          <div className="flex-1">
            <label className="block text-xs text-gray-400 mb-1">设备说明</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full bg-gray-700 text-white px-2 py-1.5 rounded border border-gray-600 focus:border-orange-500 focus:outline-none text-sm"
              placeholder="设备说明"
            />
          </div>
          {needsConfigType && (
            <div className="flex-1">
              <label className="block text-xs text-gray-400 mb-1">配置类型</label>
              <div className="flex gap-1">
                <button
                  onClick={() => setConfigType('dry-contact')}
                  className={`flex-1 px-2 py-1.5 rounded text-sm border ${
                    configType === 'dry-contact'
                      ? 'bg-orange-500 border-orange-500 text-white'
                      : 'bg-gray-700 border-gray-600 text-gray-300 hover:border-gray-500'
                  }`}
                >
                  干接点
                </button>
                <button
                  onClick={() => {
                    setOnlyPT(false);
                    setConfigType('ethernet');
                  }}
                  className={`flex-1 px-2 py-1.5 rounded text-sm border ${
                    configType === 'ethernet'
                      ? 'bg-orange-500 border-orange-500 text-white'
                      : 'bg-gray-700 border-gray-600 text-gray-300 hover:border-gray-500'
                  }`}
                >
                  以太网
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 干接点配置区域 */}
        {isDryContact && needsValveConfig && (
          <>

            {/* 阀门配置 */}
            <div className="mb-4">
              <div className="flex items-center gap-3">
                <span className="text-xs text-gray-400 whitespace-nowrap">阀门配置</span>
                <div className="flex-1 flex gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-gray-500">主阀</span>
                    <input
                      type="number"
                      value={inputValves}
                      onChange={(e) => setInputValves(parseInt(e.target.value) || 0)}
                      className="w-16 bg-gray-700 text-white px-2 py-1 rounded border border-gray-600 focus:border-orange-500 focus:outline-none text-xs text-center"
                      min="0"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-gray-500">支阀</span>
                    <input
                      type="number"
                      value={outputValves}
                      onChange={(e) => setOutputValves(parseInt(e.target.value) || 0)}
                      className="w-16 bg-gray-700 text-white px-2 py-1 rounded border border-gray-600 focus:border-orange-500 focus:outline-none text-xs text-center"
                      min="0"
                    />
                  </div>
                  <span className="text-xs text-gray-500">(气动阀)</span>
                </div>
              </div>
            </div>

            {/* DI勾选项 - 仅PT时不显示 */}
            {!onlyPT && (
              <div className="mb-3">
                <label className="block text-xs text-gray-400 mb-2">DI点位配置</label>
                <div className="flex flex-wrap gap-2">
                  <label className="flex items-center gap-1 bg-gray-700 px-2 py-1.5 rounded cursor-pointer hover:bg-gray-600">
                    <input
                      type="checkbox"
                      checked={drivePressureLow}
                      onChange={(e) => setDrivePressureLow(e.target.checked)}
                      className="w-4 h-4 accent-orange-500"
                    />
                    <span className="text-xs text-gray-200">驱动压力低</span>
                  </label>
                  {!isPanelDevice && (
                    <label className="flex items-center gap-1 bg-gray-700 px-2 py-1.5 rounded cursor-pointer hover:bg-gray-600">
                      <input
                        type="checkbox"
                        checked={exhaustInsufficient}
                        onChange={(e) => setExhaustInsufficient(e.target.checked)}
                        className="w-4 h-4 accent-orange-500"
                      />
                      <span className="text-xs text-gray-200">排风不足</span>
                    </label>
                  )}
                  <label className="flex items-center gap-1 bg-gray-700 px-2 py-1.5 rounded cursor-pointer hover:bg-gray-600">
                    <input
                      type="checkbox"
                      checked={emo}
                      onChange={(e) => setEmo(e.target.checked)}
                      className="w-4 h-4 accent-orange-500"
                    />
                    <span className="text-xs text-gray-200">EMO</span>
                  </label>
                  <label className="flex items-center gap-1 bg-gray-700 px-2 py-1.5 rounded cursor-pointer hover:bg-gray-600">
                    <input
                      type="checkbox"
                      checked={powerFault}
                      onChange={(e) => setPowerFault(e.target.checked)}
                      className="w-4 h-4 accent-orange-500"
                    />
                    <span className="text-xs text-gray-200">电源故障</span>
                  </label>
                </div>
              </div>
            )}

            {/* PT模式 */}
            <div className="mb-4">
              <label className="block text-xs text-gray-400 mb-1">PT模式</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => setPtMode('single')}
                  className={`h-9 rounded border text-sm px-1 ${
                    ptMode === 'single'
                      ? 'bg-orange-500 border-orange-500 text-white'
                      : 'bg-gray-700 border-gray-600 text-gray-300 hover:border-gray-500'
                  }`}
                >
                  单PT <span className="text-xs opacity-70">(AI=1)</span>
                </button>
                <button
                  onClick={() => setPtMode('mainOnly')}
                  className={`h-9 rounded border text-sm px-1 ${
                    ptMode === 'mainOnly'
                      ? 'bg-orange-500 border-orange-500 text-white'
                      : 'bg-gray-700 border-gray-600 text-gray-300 hover:border-gray-500'
                  }`}
                >
                  仅主阀 <span className="text-xs opacity-70">(AI={inputValves})</span>
                </button>
                <button
                  onClick={() => setPtMode('allValves')}
                  className={`h-9 rounded border text-sm px-1 ${
                    ptMode === 'allValves'
                      ? 'bg-orange-500 border-orange-500 text-white'
                      : 'bg-gray-700 border-gray-600 text-gray-300 hover:border-gray-500'
                  }`}
                >
                  所有阀门 <span className="text-xs opacity-70">(AI={totalValves})</span>
                </button>
              </div>
            </div>
          </>
        )}

        {/* 以太网模式 - 仅阀门配置 */}
        {!isDryContact && needsValveConfig && (
          <div className="mb-4">
            <div className="flex items-center gap-3">
              <span className="text-xs text-gray-400 whitespace-nowrap">阀门配置</span>
              <div className="flex-1 flex gap-2">
                <div className="flex items-center gap-1">
                  <span className="text-xs text-gray-500">主阀</span>
                  <input
                    type="number"
                    value={inputValves}
                    onChange={(e) => setInputValves(parseInt(e.target.value) || 0)}
                    className="w-16 bg-gray-700 text-white px-2 py-1 rounded border border-gray-600 focus:border-orange-500 focus:outline-none text-xs text-center"
                    min="0"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-xs text-gray-500">支阀</span>
                  <input
                    type="number"
                    value={outputValves}
                    onChange={(e) => setOutputValves(parseInt(e.target.value) || 0)}
                    className="w-16 bg-gray-700 text-white px-2 py-1 rounded border border-gray-600 focus:border-orange-500 focus:outline-none text-xs text-center"
                    min="0"
                  />
                </div>
                <span className="text-xs text-gray-500">(气动阀)</span>
              </div>
            </div>
          </div>
        )}

        {/* 添加点位区域 */}
        <div className="mb-3">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-xs text-gray-400">添加：</span>
            {/* 类型选择 */}
            <div className="flex gap-1">
              {(['DI', 'DO', 'AI', 'AO'] as PointType[]).map(type => (
                <button
                  key={type}
                  onClick={() => setSelectedPointType(type)}
                  className={`px-2 py-1 rounded text-xs font-medium ${
                    selectedPointType === type
                      ? `${getPointTypeColor(type)} text-white`
                      : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newPointName}
              onChange={(e) => setNewPointName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && newPointComment.trim() && addPoint()}
              className="flex-1 bg-gray-700 text-white px-2 py-1 rounded border border-gray-600 focus:border-orange-500 focus:outline-none text-xs"
              placeholder="点位名称 *"
            />
            <input
              type="text"
              value={newPointComment}
              onChange={(e) => setNewPointComment(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && newPointName.trim() && addPoint()}
              className="flex-1 bg-gray-700 text-white px-2 py-1 rounded border border-gray-600 focus:border-orange-500 focus:outline-none text-xs"
              placeholder="点位注释 *"
            />
            <button
              onClick={addPoint}
              disabled={!newPointName.trim() || !newPointComment.trim()}
              className={`w-6 h-6 rounded flex items-center justify-center text-sm font-bold ${
                newPointName.trim() && newPointComment.trim()
                  ? 'bg-orange-500 text-white hover:bg-orange-600'
                  : 'bg-gray-600 text-gray-500 cursor-not-allowed'
              }`}
            >
              +
            </button>
          </div>
        </div>

        {/* 点位计算结果 */}
        <div className="mb-4">
          <label className="block text-xs text-gray-400 mb-2">点位计算结果</label>
          <div className="grid grid-cols-4 gap-2">
            {/* DI */}
            <div className="bg-gray-700 rounded p-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-gray-400">DI</span>
                <span className="text-sm font-semibold text-yellow-400">{diPoints}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {extraPoints.DI.map((point, idx) => (
                  <span key={idx} className="inline-flex items-center gap-0.5 bg-yellow-600 text-white text-xs px-1.5 py-0.5 rounded" title={point.comment}>
                    {point.name}
                    <button onClick={() => removePoint('DI', idx)} className="hover:text-red-300">×</button>
                  </span>
                ))}
              </div>
            </div>
            {/* DO */}
            <div className="bg-gray-700 rounded p-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-gray-400">DO</span>
                <span className="text-sm font-semibold text-blue-400">{doPoints}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {extraPoints.DO.map((point, idx) => (
                  <span key={idx} className="inline-flex items-center gap-0.5 bg-blue-600 text-white text-xs px-1.5 py-0.5 rounded" title={point.comment}>
                    {point.name}
                    <button onClick={() => removePoint('DO', idx)} className="hover:text-red-300">×</button>
                  </span>
                ))}
              </div>
            </div>
            {/* AI */}
            <div className="bg-gray-700 rounded p-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-gray-400">AI</span>
                <span className="text-sm font-semibold text-purple-400">{aiPoints}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {extraPoints.AI.map((point, idx) => (
                  <span key={idx} className="inline-flex items-center gap-0.5 bg-purple-600 text-white text-xs px-1.5 py-0.5 rounded" title={point.comment}>
                    {point.name}
                    <button onClick={() => removePoint('AI', idx)} className="hover:text-red-300">×</button>
                  </span>
                ))}
              </div>
            </div>
            {/* AO */}
            <div className="bg-gray-700 rounded p-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-gray-400">AO</span>
                <span className="text-sm font-semibold text-green-400">{aoPoints}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {extraPoints.AO.map((point, idx) => (
                  <span key={idx} className="inline-flex items-center gap-0.5 bg-green-600 text-white text-xs px-1.5 py-0.5 rounded" title={point.comment}>
                    {point.name}
                    <button onClick={() => removePoint('AO', idx)} className="hover:text-red-300">×</button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 计算公式说明 */}
        <div className="mb-4 p-2 bg-gray-700 rounded text-xs text-gray-300">
          {isDryContact ? (
            onlyPT ? (
              <div>仅 PT 模式：DI=0 | DO=0 | AI={aiPoints} | AO=0</div>
            ) : (
              <div>DI = 勾选({baseDiCount}) + 额外({extraPoints.DI.length}) + 阀门({totalValves}) = {totalDiCount} | DO = {totalValves} + 额外({extraPoints.DO.length}) | AI = {ptMode === 'single' ? '1' : ptMode === 'mainOnly' ? `${inputValves}(主阀)` : `${totalValves}(所有阀门)`} + 额外({extraPoints.AI.length}) | AO = {extraPoints.AO.length}</div>
            )
          ) : (
            <div>以太网: DI={extraPoints.DI.length}, DO={totalValves} + 额外({extraPoints.DO.length}), AI={extraPoints.AI.length}, AO={extraPoints.AO.length}</div>
          )}
        </div>

        {/* 操作按钮 */}
        <div className="flex gap-2 justify-end">
          <button onClick={onClose} className="px-4 py-2 bg-gray-600 text-gray-300 rounded hover:bg-gray-500">
            取消
          </button>
          <button onClick={handleSave} className="px-4 py-2 bg-orange-500 text-white rounded hover:bg-orange-600">
            保存
          </button>
        </div>
      </div>
    </div>
  );
};

export default ValveDeviceModal;
