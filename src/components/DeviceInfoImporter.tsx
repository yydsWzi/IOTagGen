import React, { useState, useRef } from 'react';
import { Upload, Download, X, AlertCircle, CheckCircle, FileSpreadsheet, Trash2 } from 'lucide-react';
import { DeviceInfoImporter as DeviceImporter } from '../export';
import { findMatchingDeviceType, getImportedDeviceConfig } from '../export/tools/DeviceInfoImporter';
import type {
  ImportValidationResult,
  ImportValidationError,
  OverflowCheckResult,
  ImportedDevice,
  CabinetEmptyPoints,
  OccupiedRowMap,
  CustomDevicePoint,
} from '../export';
import type { DeviceTypeConfig, PLCConfig } from '../types';
import { useConfigStore } from '../store/configStore';
import { BusyInteractionGuard, waitForBusyGuardPaint } from './BusyInteractionGuard';

interface DeviceInfoImporterProps {
  onDevicesImported: (devices: ImportedDevice[]) => void;
  oldSheetCabinets?: string[];
  oldSheetEmptyPoints?: CabinetEmptyPoints;
  occupiedSlots?: OccupiedRowMap;
  configs?: PLCConfig[];
}

export const DeviceInfoImporter: React.FC<DeviceInfoImporterProps> = ({
  onDevicesImported,
  oldSheetCabinets = [],
  oldSheetEmptyPoints,
  occupiedSlots,
  configs,
}) => {
  const { config, deviceTypes } = useConfigStore();
  const importerConfigs = configs && configs.length > 0 ? configs : config;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [importResult, setImportResult] = useState<ImportValidationResult | null>(null);
  const [overflowResult, setOverflowResult] = useState<OverflowCheckResult | null>(null);
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [showOverflowModal, setShowOverflowModal] = useState(false);
  const [importedDevices, setImportedDevices] = useState<ImportedDevice[]>([]);
  const [showValvePopup, setShowValvePopup] = useState(false);
  const [pendingValveDevices, setPendingValveDevices] = useState<ImportedDevice[]>([]);
  const [currentValveDeviceIndex, setCurrentValveDeviceIndex] = useState(0);
  const [currentValveBaseConfig, setCurrentValveBaseConfig] = useState<DeviceTypeConfig | null>(null);
  const [currentValvePoints, setCurrentValvePoints] = useState<CustomDevicePoint[]>([]);
  const [valveConfiguredDevices, setValveConfiguredDevices] = useState<ImportedDevice[]>([]);

  const handleDownloadTemplate = () => {
    DeviceImporter.downloadImportTemplate(deviceTypes);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsLoading(true);
    setImportResult(null);
    setOverflowResult(null);
    setImportedDevices([]);
    setPendingValveDevices([]);
    setCurrentValveDeviceIndex(0);
    setShowValvePopup(false);
    await waitForBusyGuardPaint();

    try {
      const importer = new DeviceImporter(importerConfigs, deviceTypes, oldSheetCabinets);
      const result = await importer.parseExcel(file);
      setImportResult(result);

      if (!result.success) {
        setShowValidationModal(true);
      } else {
        const popupDevices = importer.getDevicesNeedingValvePopup(result.devices);
        if (popupDevices.length > 0) {
          setValveConfiguredDevices(result.devices);
          setPendingValveDevices(popupDevices);
          setCurrentValveDeviceIndex(0);
          openValvePopup(0, popupDevices, result.devices, importer);
        } else {
          finishImport(result.devices);
        }
      }
    } finally {
      setIsLoading(false);
      e.target.value = '';
    }
  };

  const finishImport = (devices: ImportedDevice[]) => {
    setImportedDevices(devices);
    const importer = new DeviceImporter(importerConfigs, deviceTypes, oldSheetCabinets);
    const overflowCheck = occupiedSlots
      ? importer.checkOverflow(devices, occupiedSlots)
      : oldSheetEmptyPoints && Object.keys(oldSheetEmptyPoints).length > 0
      ? importer.checkOldSheetOverflow(devices, oldSheetEmptyPoints)
      : importer.checkOverflow(devices);
    setOverflowResult(overflowCheck);

    if (!overflowCheck.success) {
      setShowOverflowModal(true);
    } else {
      onDevicesImported(devices);
    }
  };

  const openValvePopup = (
    index: number,
    popupDevices: ImportedDevice[],
    allDevices: ImportedDevice[],
    importer: DeviceImporter
  ) => {
    const device = popupDevices[index];
    const definition = findMatchingDeviceType(deviceTypes, device.deviceType);
    const baseConfig = definition && getImportedDeviceConfig(device, definition);
    if (!baseConfig) {
      // 找不到基础配置时直接跳过
      if (index + 1 < popupDevices.length) {
        setCurrentValveDeviceIndex(index + 1);
        openValvePopup(index + 1, popupDevices, allDevices, importer);
      } else {
        setShowValvePopup(false);
        finishImport(allDevices);
      }
      return;
    }

    const customConfig = importer.buildCustomValveConfig(device, baseConfig);
    setCurrentValveBaseConfig(baseConfig);
    setCurrentValvePoints(customConfig?.customPoints || []);
    setShowValvePopup(true);
  };

  const handleValvePopupConfirm = () => {
    if (!currentValveBaseConfig) return;

    const importer = new DeviceImporter(importerConfigs, deviceTypes, oldSheetCabinets);
    const device = pendingValveDevices[currentValveDeviceIndex];
    const newCustomConfig = importer.createCustomConfigFromPoints(
      device,
      currentValveBaseConfig,
      currentValvePoints
    );

    const updatedDevices = valveConfiguredDevices.map((d) =>
      d.id === device.id && d.name === device.name && d.cabinetName === device.cabinetName
        ? { ...d, customConfig: newCustomConfig }
        : d
    );
    setValveConfiguredDevices(updatedDevices);

    const nextIndex = currentValveDeviceIndex + 1;
    if (nextIndex < pendingValveDevices.length) {
      setCurrentValveDeviceIndex(nextIndex);
      const nextDevice = pendingValveDevices[nextIndex];
      const nextBaseConfig = deviceTypes.find(
        (dt) => dt.name === nextDevice.deviceType || dt.aliases.includes(nextDevice.deviceType)
      );
      if (nextBaseConfig) {
        const nextCustomConfig = importer.buildCustomValveConfig(nextDevice, nextBaseConfig);
        setCurrentValveBaseConfig(nextBaseConfig);
        setCurrentValvePoints(nextCustomConfig?.customPoints || []);
      }
    } else {
      setShowValvePopup(false);
      setPendingValveDevices([]);
      setCurrentValveDeviceIndex(0);
      finishImport(updatedDevices);
    }
  };

  const handleValvePopupCancel = () => {
    setShowValvePopup(false);
    setPendingValveDevices([]);
    setCurrentValveDeviceIndex(0);
    setValveConfiguredDevices([]);
  };

  const updateValvePoint = (index: number, updates: Partial<CustomDevicePoint>) => {
    setCurrentValvePoints((prev) =>
      prev.map((p, i) => (i === index ? { ...p, ...updates } : p))
    );
  };

  const addValvePoint = () => {
    setCurrentValvePoints((prev) => [
      ...prev,
      { tagName: '', comment: '', ioType: 'DO', isNC: false },
    ]);
  };

  const removeValvePoint = (index: number) => {
    setCurrentValvePoints((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRetryImport = () => {
    setShowValidationModal(false);
    setShowOverflowModal(false);
    setShowValvePopup(false);
    setPendingValveDevices([]);
    setCurrentValveDeviceIndex(0);
    setValveConfiguredDevices([]);
    fileInputRef.current?.click();
  };

  const handleConfirmWithOverflow = () => {
    if (importedDevices.length > 0) {
      onDevicesImported(importedDevices);
    }
    setShowOverflowModal(false);
  };

  // 清除已导入的设备信息，允许重新导入新文件
  const handleClearImport = () => {
    setImportedDevices([]);
    setImportResult(null);
    setOverflowResult(null);
    setShowValidationModal(false);
    setShowOverflowModal(false);
    setShowValvePopup(false);
    setPendingValveDevices([]);
    setCurrentValveDeviceIndex(0);
    setValveConfiguredDevices([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    onDevicesImported([]);
  };

  const renderValidationErrors = () => {
    if (!importResult || importResult.errors.length === 0) return null;

    const emptyErrors = importResult.errors.filter((e) => e.type === 'empty');
    const unknownDeviceErrors = importResult.errors.filter((e) => e.type === 'unknown_device_type');
    const unknownCabinetErrors = importResult.errors.filter((e) => e.type === 'unknown_cabinet');
    const invalidTestButtonErrors = importResult.errors.filter((e) => e.type === 'invalid_test_button');
    const invalidExpansionValveErrors = importResult.errors.filter((e) => e.type === 'invalid_expansion_valve');
    const invalidValveCountErrors = importResult.errors.filter((e) => e.type === 'invalid_valve_count');
    const invalidPresetErrors = importResult.errors.filter((e) => e.type === 'invalid_preset_remark');
    const mixedEquipmentTypeErrors = importResult.errors.filter((e) => e.type === 'mixed_equipment_type');

    return (
      <div className="space-y-4">
        {mixedEquipmentTypeErrors.length > 0 && <div>
          <p className="mb-2 font-bold text-red-400">❌ 同一设备归属于多个设备类型（{mixedEquipmentTypeErrors.length}处）：</p>
          <ul className="max-h-40 list-inside list-disc overflow-auto text-sm text-gray-300">
            {mixedEquipmentTypeErrors.map((error, index) => error.type === 'mixed_equipment_type' && (
              <li key={index}>
                设备“{error.deviceName}”第{error.rowNumber}行的类型“{error.deviceTypeName}”与第{error.existingRowNumber}行的类型“{error.existingDeviceTypeName}”不一致
              </li>
            ))}
          </ul>
        </div>}
        {invalidPresetErrors.length > 0 && <div>
          <p className="mb-2 font-bold text-red-400">设备预设备注无效</p>
          <ul className="max-h-40 list-inside list-disc overflow-auto text-sm text-gray-300">
            {invalidPresetErrors.map(error => <li key={error.rowNumber}>第 {error.rowNumber} 行：{error.message}</li>)}
          </ul>
        </div>}
        {importResult.skippedHintRows.length > 0 && (
          <div>
            <p className="text-blue-400 font-bold mb-2">
              ℹ️ 已自动跳过模板填写提示行：
            </p>
            <ul className="text-gray-300 text-sm space-y-1 list-disc list-inside">
              {importResult.skippedHintRows.map((rowNumber, index) => (
                <li key={index}>第{rowNumber}行（请删除该行后再导入，或保留由系统自动忽略）</li>
              ))}
            </ul>
          </div>
        )}

        {emptyErrors.length > 0 && (
          <div>
            <p className="text-red-400 font-bold mb-2">
              ❌ 必填字段为空（{emptyErrors.length}处）：
            </p>
            <ul className="text-gray-300 text-sm space-y-1 list-disc list-inside max-h-40 overflow-auto">
              {emptyErrors.slice(0, 20).map((error, index) => (
                <li key={index}>
                  第{error.rowNumber}行：{error.fieldName}
                </li>
              ))}
              {emptyErrors.length > 20 && (
                <li className="text-gray-500">... 还有{emptyErrors.length - 20}处错误</li>
              )}
            </ul>
          </div>
        )}

        {unknownDeviceErrors.length > 0 && (
          <div>
            <p className="text-orange-400 font-bold mb-2">
              ⚠️ 未知设备类型（{importResult.unknownDeviceTypes.length}种）：
            </p>
            <ul className="text-gray-300 text-sm space-y-1 list-disc list-inside">
              {importResult.unknownDeviceTypes.map((type, index) => (
                <li key={index}>
                  "{type}"（出现在第{unknownDeviceErrors.find((e) => e.deviceTypeName === type)?.rowNumber}行）
                </li>
              ))}
            </ul>
          </div>
        )}

        {unknownCabinetErrors.length > 0 && (
          <div>
            <p className="text-yellow-400 font-bold mb-2">
              ⚠️ 未知盘柜（{importResult.unknownCabinets.length}个）：
            </p>
            <ul className="text-gray-300 text-sm space-y-1 list-disc list-inside">
              {importResult.unknownCabinets.map((cabinet, index) => (
                <li key={index}>
                  "{cabinet}"（出现在第{unknownCabinetErrors.find((e) => e.cabinetName === cabinet)?.rowNumber}行）
                </li>
              ))}
            </ul>
            <p className="text-gray-400 text-xs mt-2">
              {oldSheetCabinets.length > 0 ? '当前导入IO表中的盘柜列表：' : '当前配置的盘柜列表：'}
            </p>
            <ul className="text-gray-400 text-xs space-y-0.5 list-disc list-inside">
              {(oldSheetCabinets.length > 0
                ? oldSheetCabinets
                : (Array.isArray(importerConfigs) ? importerConfigs : [importerConfigs])
                    .flatMap((plcConfig) => plcConfig.cabinets)
                    .filter((cabinet) => !cabinet.isCPUOnly)
                    .map((cabinet) => cabinet.name)
              ).map((cabinetName) => (
                <li key={cabinetName}>{cabinetName}</li>
              ))}
            </ul>
          </div>
        )}

        {invalidTestButtonErrors.length > 0 && (
          <div>
            <p className="text-red-400 font-bold mb-2">
              ❌ "带测试按钮"备注只能用于 LAU 设备类型（{invalidTestButtonErrors.length}处）：
            </p>
            <ul className="text-gray-300 text-sm space-y-1 list-disc list-inside max-h-40 overflow-auto">
              {invalidTestButtonErrors.map((error, index) => (
                <li key={index}>
                  第{error.rowNumber}行：设备类型为"{error.deviceTypeName}"，但备注包含"带测试按钮"
                </li>
              ))}
            </ul>
          </div>
        )}

        {invalidExpansionValveErrors.length > 0 && (
          <div>
            <p className="text-red-400 font-bold mb-2">
              ❌ "带扩充口气动阀"备注只能用于 VMB 设备类型（{invalidExpansionValveErrors.length}处）：
            </p>
            <ul className="text-gray-300 text-sm space-y-1 list-disc list-inside max-h-40 overflow-auto">
              {invalidExpansionValveErrors.map((error, index) => (
                <li key={index}>
                  第{error.rowNumber}行：设备类型为"{error.deviceTypeName}"，但备注包含"带扩充口气动阀"
                </li>
              ))}
            </ul>
          </div>
        )}

        {invalidValveCountErrors.length > 0 && (
          <div>
            <p className="text-red-400 font-bold mb-2">
              ❌ "[X]进[Y]出"备注只能用于 VDB/VDP/VMB 设备类型（{invalidValveCountErrors.length}处）：
            </p>
            <ul className="text-gray-300 text-sm space-y-1 list-disc list-inside max-h-40 overflow-auto">
              {invalidValveCountErrors.map((error, index) => (
                <li key={index}>
                  第{error.rowNumber}行：设备类型为"{error.deviceTypeName}"，但备注包含"{error.remark}"
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  };

  const renderOverflowErrors = () => {
    if (!overflowResult || overflowResult.overflowErrors.length === 0) return null;

    return (
      <div className="space-y-3">
        {overflowResult.overflowErrors.map((cabinetError, index) => (
          <div key={index} className="bg-gray-800 rounded-lg p-3">
            <p className="text-white font-bold mb-2">盘柜：{cabinetError.cabinetName.toUpperCase()}</p>
            <ul className="space-y-1">
              {cabinetError.errors.map((error, idx) => (
                <li key={idx} className="text-red-400 text-sm">
                  {error.type}: 需要{error.required}点，可用{error.available}点（超出{error.exceeded}点）
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="text-gray-400 text-xs mt-2">
          请调整Excel表格中设备对应的盘柜分配后重新导入。模块配置当前不可调整。
        </p>
      </div>
    );
  };

  return (
    <div className="bg-gray-800 rounded-lg p-4">
      <BusyInteractionGuard active={isLoading} />
      <h3 className="text-white font-bold text-lg flex items-center gap-2 mb-4">
        <span className="text-orange-500">●</span>
        设备信息导入
      </h3>

      <div className="space-y-3">
        <div className="flex gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading}
            className="flex-1 flex items-center justify-center gap-2 py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-600 disabled:text-gray-400 text-white rounded-lg font-medium transition-colors"
          >
            <Upload className="w-5 h-5" />
            {isLoading ? '导入中...' : '导入设备信息'}
          </button>
          <button
            onClick={handleDownloadTemplate}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-gray-700 hover:bg-gray-600 text-white rounded-lg font-medium transition-colors"
          >
            <Download className="w-5 h-5" />
            下载模板
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          onChange={handleFileChange}
          className="hidden"
        />

        {importedDevices.length > 0 && (
          <div className="flex items-center justify-between gap-2 p-3 bg-green-900/30 rounded-lg">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle className="w-5 h-5 text-green-400 flex-shrink-0" />
              <span className="text-green-400 text-sm">
                成功导入 {importedDevices.length} 台设备
                {importResult && importResult.skippedNonIODevices.length > 0 && (
                  <span className="text-yellow-400 ml-2">
                    （已跳过 {importResult.skippedNonIODevices.length} 台"非IO"设备）
                  </span>
                )}
                {importResult && importResult.skippedHintRows.length > 0 && (
                  <span className="text-blue-400 ml-2">
                    （已跳过第 {importResult.skippedHintRows.join('、')} 行填写提示）
                  </span>
                )}
              </span>
            </div>
            <button
              onClick={handleClearImport}
              className="flex items-center gap-1 px-2 py-1 text-gray-400 hover:text-red-400 hover:bg-gray-700 rounded text-xs transition-colors flex-shrink-0"
              title="清除导入的设备信息，重新导入"
            >
              <Trash2 className="w-3 h-3" />
              清除
            </button>
          </div>
        )}

        {importResult && importResult.skippedNonIODevices.length > 0 && importedDevices.length > 0 && (
          <details className="text-xs text-gray-400">
            <summary className="cursor-pointer hover:text-gray-300">
              查看被跳过的"非IO"设备（{importResult.skippedNonIODevices.length}台）
            </summary>
            <ul className="mt-1 space-y-0.5 list-disc list-inside text-gray-500 max-h-32 overflow-auto">
              {importResult.skippedNonIODevices.map((d, i) => (
                <li key={i}>{d.name}（{d.deviceType}）— {d.remark}</li>
              ))}
            </ul>
          </details>
        )}

        <div className="text-gray-400 text-xs space-y-2">
          <div>
            <p className="text-gray-300 font-medium mb-1">基本导入</p>
            <p>● 点击"导入设备信息"选择Excel文件</p>
            <p>● 请确保表中填写的设备类型和所属盘柜已定义。预留盘柜可暂不分配设备。</p>
            <p>● 系统将自动验证数据并检测点位容量</p>
          </div>
          <div>
            <p className="text-gray-300 font-medium mb-1">通用备注</p>
            <p>● 备注填写"非IO"的设备将被跳过，不占用PLC点位</p>
            <p>● 多条备注可用"、"分隔，例如"带扩充口气动阀、2进8出"</p>
          </div>
          <div>
            <p className="text-gray-300 font-medium mb-1">设备专属备注</p>
            <p>● LAU 填写"带测试按钮"：额外生成 1 个 TEST DI 点位</p>
            <p>● VMB 填写"带扩充口气动阀"：额外生成 1 个 AEXP DO 点位（NC），TagName-SCADA 列高亮黄色</p>
            <p>● VDB/VDP/VMB 填写"[X]进[Y]出"（如"2进8出"）：按实际阀门数量调整点位</p>
            <p className="pl-3 text-gray-500">- 数量 ≤ 默认配置：自动裁剪，从最后一个阀门向前舍弃</p>
            <p className="pl-3 text-gray-500">- 数量 &gt; 默认配置：弹出"配置阀门点位"窗口，补充或修改点位</p>
          </div>
        </div>
      </div>

      {showValidationModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 rounded-lg p-6 max-w-2xl w-full max-h-[80vh] overflow-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-bold text-lg flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-red-400" />
                导入验证失败
              </h3>
              <button
                onClick={() => setShowValidationModal(false)}
                className="p-1 hover:bg-gray-700 rounded transition-colors"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            {renderValidationErrors()}

            <div className="flex justify-end gap-2 mt-6">
              <button
                onClick={() => setShowValidationModal(false)}
                className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded transition-colors"
              >
                取消
              </button>
              <button
                onClick={handleRetryImport}
                className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded transition-colors"
              >
                重新导入
              </button>
            </div>
          </div>
        </div>
      )}

      {showOverflowModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 rounded-lg p-6 max-w-2xl w-full max-h-[80vh] overflow-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-bold text-lg flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-yellow-400" />
                点位容量溢出警告
              </h3>
              <button
                onClick={() => setShowOverflowModal(false)}
                className="p-1 hover:bg-gray-700 rounded transition-colors"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            <p className="text-yellow-400 mb-4">
              ⚠️ 以下盘柜点位容量不足，请调整设备分配：
            </p>

            {renderOverflowErrors()}

            <div className="flex justify-end gap-2 mt-6">
              <button
                onClick={() => setShowOverflowModal(false)}
                className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded transition-colors"
              >
                取消
              </button>
              <button
                onClick={handleConfirmWithOverflow}
                className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded transition-colors"
              >
                继续导入
              </button>
            </div>
          </div>
        </div>
      )}

      {showValvePopup && pendingValveDevices.length > 0 && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-gray-800 rounded-lg p-6 max-w-4xl w-full max-h-[85vh] overflow-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-white font-bold text-lg flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-blue-400" />
                配置阀门点位
                {pendingValveDevices.length > 1 && (
                  <span className="text-sm font-normal text-gray-400">
                    （{currentValveDeviceIndex + 1} / {pendingValveDevices.length}）
                  </span>
                )}
              </h3>
              <button
                onClick={handleValvePopupCancel}
                className="p-1 hover:bg-gray-700 rounded transition-colors"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            {(() => {
              const device = pendingValveDevices[currentValveDeviceIndex];
              return (
                <div className="mb-4 text-sm text-gray-300">
                  <p>
                    设备：<span className="text-white font-medium">{device.name}</span>
                    <span className="mx-2 text-gray-500">|</span>
                    类型：<span className="text-white font-medium">{device.deviceType}</span>
                    <span className="mx-2 text-gray-500">|</span>
                    备注：<span className="text-white font-medium">{device.remark}</span>
                  </p>
                  <p className="mt-1 text-gray-400">
                    备注中的阀门数量大于当前设备类型配置，请补充或调整多出来的点位信息（原有默认点位也可修改）。
                  </p>
                </div>
              );
            })()}

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left text-gray-300">
                <thead className="text-xs text-gray-400 uppercase bg-gray-700">
                  <tr>
                    <th className="px-3 py-2 rounded-tl-lg">IO 类型</th>
                    <th className="px-3 py-2">点位名称后缀</th>
                    <th className="px-3 py-2">注释后缀</th>
                    <th className="px-3 py-2 text-center">NC</th>
                    <th className="px-3 py-2 rounded-tr-lg text-center">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {currentValvePoints.map((point, index) => (
                    <tr key={index} className="border-b border-gray-700">
                      <td className="px-3 py-2">
                        <select
                          value={point.ioType}
                          onChange={(e) =>
                            updateValvePoint(index, {
                              ioType: e.target.value as 'DI' | 'DO' | 'AI' | 'AO',
                            })
                          }
                          className="w-full bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white text-xs"
                        >
                          <option value="DI">DI</option>
                          <option value="DO">DO</option>
                          <option value="AI">AI</option>
                          <option value="AO">AO</option>
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={point.tagName}
                          onChange={(e) => updateValvePoint(index, { tagName: e.target.value })}
                          placeholder="如 MS2_RSD"
                          className="w-full bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white text-xs"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={point.comment}
                          onChange={(e) => updateValvePoint(index, { comment: e.target.value })}
                          placeholder="如 主阀2_远程关断"
                          className="w-full bg-gray-900 border border-gray-600 rounded px-2 py-1 text-white text-xs"
                        />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={!!point.isNC}
                          disabled={point.ioType !== 'DO'}
                          onChange={(e) => updateValvePoint(index, { isNC: e.target.checked })}
                          className="w-4 h-4 accent-blue-600"
                        />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <button
                          onClick={() => removeValvePoint(index)}
                          className="text-red-400 hover:text-red-300 text-xs"
                        >
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <button
              onClick={addValvePoint}
              className="mt-3 px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-white text-xs rounded transition-colors"
            >
              + 添加点位
            </button>

            <div className="flex justify-end gap-2 mt-6">
              <button
                onClick={handleValvePopupCancel}
                className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded transition-colors"
              >
                取消
              </button>
              <button
                onClick={handleValvePopupConfirm}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
              >
                {currentValveDeviceIndex < pendingValveDevices.length - 1 ? '下一步' : '确认并导入'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
