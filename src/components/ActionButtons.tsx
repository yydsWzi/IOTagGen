/**
 * 全局操作按钮组件
 *
 * ===== 功能说明 =====
 * 根据当前活动页面提供不同的操作按钮：
 * - 保存配置：保存到localStorage（config 页面可用）
 * - 导出配置：导出为JSON文件（config 页面可用）
 * - 导入配置：从JSON文件导入（config 页面可用）
 * - 导出Excel：根据当前页面导出不同内容
 * - 重置：根据当前页面重置不同配置
 *
 * 电力拉线表页面 (power-cable) 的导出/重置通过页面内自身按钮完成，
 * 顶部工具栏仅保留保存按钮（保存导入的电力负载数据）。
 */

import { useState, useRef } from 'react';
import { Save, Download, RotateCcw, Upload, FileJson } from 'lucide-react';
import { useConfigStore } from '../store/configStore';
import { findDuplicateCabinetNames } from '../export/template/WorkbookTemplateContract';
import { useIOAddContext } from '../contexts/IOAddContext';
import { useSharedIO } from '../contexts/SharedIOContext';
import * as XLSX from 'xlsx-js-style';
import { isElectron, showSaveDialog, writeFile, createConfigBackup, downloadFile } from '../lib/electronExport';
import { generateWorkbooks, findAllConflictsWithDetails, findInvalidAddressRanges, AddressConflictParams } from '../export';
import { ConflictAlert } from './ConflictAlert';

const STORAGE_KEY = 'plcConfigs';

interface ActionButtonsProps {
  activeTab: string;
  onResetPage: () => void;
}

export const ActionButtons: React.FC<ActionButtonsProps> = ({ activeTab, onResetPage }) => {
  const { saveToLocalStorage, resetConfig, configs, projectInfo, deviceTypes, loadFromLocalStorage, loadConfig } = useConfigStore();
  const { clearAll } = useIOAddContext();
  const { clearIO } = useSharedIO();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [conflictAlertOpen, setConflictAlertOpen] = useState(false);
  const [conflictData, setConflictData] = useState<{
    configName?: string;
    cabinetName: string;
    stationName: string;
    slotAName: string;
    slotBName: string;
    rangeAType: string;
    rangeAStart: number;
    rangeAEnd: number;
    rangeBType: string;
    rangeBStart: number;
    rangeBEnd: number;
  }[]>([]);

  // 电力拉线表页面：通过事件让 PowerCablePage 自行处理
  const isPowerCablePage = activeTab === 'power-cable';

  const handleSave = async () => {
    if (isPowerCablePage) {
      // 电力拉线表：保存当前导入的电力负载数据到 localStorage
      window.dispatchEvent(new CustomEvent('power-cable-save-request'));
      return;
    }
    let localStorageError: string | undefined;
    try {
      saveToLocalStorage();
    } catch (error) {
      localStorageError = error instanceof Error ? error.message : String(error);
    }
    const content = JSON.stringify({ configs, projectInfo, deviceTypes }, null, 2);
    try {
      if (isElectron()) {
        const backup = await createConfigBackup(projectInfo?.projectName || 'plc-config', content);
        alert(`${localStorageError ? '配置备份文件已生成，但本地存储保存失败' : '配置已保存，并生成备份文件'}：\n${backup.filePath}${localStorageError ? `\n本地存储错误：${localStorageError}` : ''}`);
      } else {
        const safeProjectName = (projectInfo?.projectName || 'plc-config')
          .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
          .replace(/[. ]+$/, '') || 'plc-config';
        const now = new Date();
        const timestamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}_${String(now.getMilliseconds()).padStart(3, '0')}`;
        const fileName = `${safeProjectName}_config_${timestamp}.json`;
        downloadFile(new Blob([content], { type: 'application/json' }), fileName);
        alert(`${localStorageError ? '配置备份文件已下载，但本地存储保存失败' : '配置已保存，并下载备份文件'}：\n${fileName}${localStorageError ? `\n本地存储错误：${localStorageError}` : ''}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      alert(`${localStorageError ? `本地存储与文件备份均失败。${localStorageError}\n` : '配置已保存到本地存储，但文件备份失败：'}${message}`);
    }
  };

  const handleReset = () => {
    switch (activeTab) {
      case 'config':
        if (confirm('确定要重置所有模块配置吗？')) {
          resetConfig();
          clearAll();
          onResetPage();
        }
        break;
      case 'config-from-io':
        if (confirm('确定要重置所有模块配置，并清除三个页面共享的 IO 表吗？')) {
          resetConfig();
          clearAll();
          clearIO();
          onResetPage();
        }
        break;
      case 'signal-table':
      case 'plc-table':
        if (confirm('确定要清除三个页面共享的 IO 表和依赖它的处理结果吗？')) {
          clearIO();
          onResetPage();
        }
        break;
      case 'io-table':
      case 'point-check':
        if (confirm('确定要清除当前页面的导入数据和处理结果吗？')) onResetPage();
        break;
      case 'tools':
        if (confirm('确定要清除工程师小工具中所有子工具的导入数据、输入和结果吗？')) onResetPage();
        break;
      case 'power-cable':
        // 电力拉线表：通知页面清除已导入的数据
        window.dispatchEvent(new CustomEvent('power-cable-reset-request'));
        break;
      default:
        if (confirm('确定要重置所有配置吗？')) {
          resetConfig();
        }
    }
  };

  const handleExportConfig = async () => {
    if (isPowerCablePage) {
      // 电力拉线表页面不需要导出项目配置 JSON
      alert('电力拉线表无需导出配置文件');
      return;
    }

    try {
      const dataStr = JSON.stringify({ configs, projectInfo, deviceTypes }, null, 2);
      const safeProjectName = (projectInfo?.projectName || 'plc-config')
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
        .replace(/[. ]+$/, '');
      const defaultFilename = `${safeProjectName || 'plc-config'}.json`;

      if (isElectron()) {
        const filePath = await showSaveDialog({
          title: '导出配置文件',
          defaultPath: defaultFilename,
          filters: [{ name: 'JSON文件', extensions: ['json'] }]
        });

        if (!filePath) return;
        const written = await writeFile(filePath, dataStr);
        if (!written) throw new Error('桌面文件写入接口未确认保存成功');
      } else {
        downloadFile(new Blob([dataStr], { type: 'application/json' }), defaultFilename);
      }
      alert('项目配置已导出');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      alert(`项目配置导出失败：${message}`);
    }
  };

  const handleImportConfig = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isPowerCablePage) {
      // 电力拉线表页面：配置导入不适用
      e.target.value = '';
      alert('电力拉线表通过页面内上传按钮导入电力负载表');
      return;
    }

    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);

        if (data.configs && Array.isArray(data.configs)) {
          const recalculatedConfigs = data.configs.map((c: any) => {
            return {
              ...c,
              cabinets: c.cabinets || [],
            };
          });
          const projectInfo = data.projectInfo || { projectName: 'CS-GMS-TEST' };
          const duplicates = findDuplicateCabinetNames(recalculatedConfigs);
          if (duplicates.length > 0) {
            throw new Error(`多个 PLC 中的盘柜名称不能重复：${duplicates.join('、')}`);
          }

          localStorage.setItem(STORAGE_KEY, JSON.stringify({ configs: recalculatedConfigs, projectInfo, deviceTypes: data.deviceTypes }));
          loadFromLocalStorage();
          alert('项目配置导入成功');
        } else {
          loadConfig(data);
          alert('项目配置导入成功');
        }
      } catch (error) {
        alert(error instanceof Error ? `导入失败：${error.message}` : '导入失败，请确保文件格式正确');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportExcel = async () => {
    if (isPowerCablePage) {
      // 电力拉线表：通知页面执行导出
      window.dispatchEvent(new CustomEvent('power-cable-export-request'));
      return;
    }

    setExporting(true);

    try {
      switch (activeTab) {
        case 'config':
          await handleExportConfigExcel();
          break;
        case 'config-from-io':
          window.dispatchEvent(new CustomEvent('io-add-export-request'));
          break;
        case 'io-table':
          await handleExportIODetailExcel();
          break;
        case 'signal-table':
          window.dispatchEvent(new CustomEvent('signal-table-export-request'));
          break;
        default:
          await handleExportConfigExcel();
      }
    } catch (error) {
      console.error('Export Excel error:', error);
      alert('导出Excel失败：' + (error instanceof Error ? error.message : '请查看控制台错误信息'));
    } finally {
      setExporting(false);
    }
  };

  /** 模块配置页面导出：与原逻辑完全一致 */
  const handleExportConfigExcel = async () => {
    let allConflicts: {
      configName: string;
      conflicts: {
        cabinetName: string;
        stationName: string;
        slotAName: string;
        slotBName: string;
        rangeAType: string;
        rangeAStart: number;
        rangeAEnd: number;
        rangeBType: string;
        rangeBStart: number;
        rangeBEnd: number;
      }[];
    }[] = [];

    for (const config of configs) {
      const params: AddressConflictParams = {
        cabinets: config.cabinets,
        diModuleSize: config.diModuleSize,
        doModuleSize: config.doModuleSize,
        aiModuleSize: config.aiModuleSize,
        aoModuleSize: config.aoModuleSize,
        addressStrategy: config.addressStrategy,
      };
      const invalidRanges = findInvalidAddressRanges(params);
      if (invalidRanges.length > 0) {
        const details = invalidRanges.slice(0, 20).map(item =>
          `${item.cabinetName} / ${item.stationName} / ${item.slotName}：${item.zone}区 ${item.start}-${item.end}`
        ).join('\n');
        alert(`存在超出有效范围的模块地址，请修改后再导出：\n${details}`);
        return;
      }
      const conflicts = findAllConflictsWithDetails(params);
      if (conflicts.length > 0) {
        allConflicts.push({
          configName: config.projectName,
          conflicts,
        });
      }
    }

    if (allConflicts.length > 0) {
      const allConflictData = allConflicts.flatMap(item =>
        item.conflicts.map(conflict => ({
          ...conflict,
          configName: item.configName,
        }))
      );
      setConflictData(allConflictData);
      setConflictAlertOpen(true);
      return;
    }

    const workbook = generateWorkbooks(configs);

    const today = new Date();
    const dateStr = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}_${String(today.getHours()).padStart(2, '0')}${String(today.getMinutes()).padStart(2, '0')}`;
    const defaultFilename = `${projectInfo?.projectName || 'PLC'}-IO_List(空)_${dateStr}.xlsx`;

    await writeWorkbook(workbook, defaultFilename);
    alert('Excel导出成功');
  };

  /** IO详情表页面导出：与"生成IO表"按钮效果一致 */
  const handleExportIODetailExcel = async () => {
    window.dispatchEvent(new CustomEvent('io-table-export-request'));
  };

  const writeWorkbook = async (workbook: XLSX.WorkBook, defaultFilename: string) => {
    if (isElectron()) {
      const filePath = await showSaveDialog({
        title: '导出Excel文件',
        defaultPath: defaultFilename,
        filters: [{ name: 'Excel文件', extensions: ['xlsx'] }]
      });

      if (filePath) {
        const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
        await writeFile(filePath, buffer);
      }
    } else {
      XLSX.writeFile(workbook, defaultFilename);
    }
  };

  const hasData = configs.some((c: any) => c.cabinets && c.cabinets.some((cab: any) => cab.stations && cab.stations.length > 0));

  // 是否显示导出Excel和重置按钮（工程师工具、帮助、意见反馈页面不显示）
  const showPageActions = !['tools', 'help', 'feedback', 'point-check', 'plc-table'].includes(activeTab);
  const showReset = !['help', 'feedback'].includes(activeTab);

  // 导出Excel按钮文本
  const exportLabel = (() => {
    switch (activeTab) {
      case 'io-table': return '导出Excel';
      case 'signal-table': return '导出Excel';
      case 'power-cable': return '导出Excel';
      default: return '导出Excel';
    }
  })();

  // 重置按钮文本
  const resetLabel = (() => {
    switch (activeTab) {
      case 'io-table': return '重置';
      case 'signal-table': return '重置';
      case 'power-cable': return '清除数据';
      default: return '重置';
    }
  })();

  // 电力拉线表页面的导出按钮是否可用（由页面通过事件控制，这里始终可用）
  const powerCableExportDisabled = false;

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={handleSave}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
        title={isPowerCablePage ? '保存电力负载数据到本地' : '保存到本地存储并生成带时间戳的配置备份文件'}
      >
        <Save className="w-3.5 h-3.5" />
        保存
      </button>

      {!isPowerCablePage && (
        <>
          <button
            onClick={handleExportConfig}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-sm font-medium transition-colors"
            title="导出项目配置为JSON文件"
          >
            <FileJson className="w-3.5 h-3.5" />
            导出配置
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            导入配置
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleImportConfig}
            className="hidden"
          />
        </>
      )}

      {showPageActions && (
          <button
            onClick={handleExportExcel}
            disabled={isPowerCablePage ? powerCableExportDisabled : (exporting || (!hasData && activeTab !== 'signal-table'))}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? '导出中...' : exportLabel}
          </button>
      )}
      {showReset && (
          <button
            onClick={handleReset}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-600 hover:bg-gray-700 text-white rounded-lg text-sm font-medium transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {resetLabel}
          </button>
      )}

      {/* 导出前地址冲突弹窗（仅 config 页面） */}
      <ConflictAlert
        isOpen={conflictAlertOpen}
        title={`导出前检查发现 ${conflictData.length} 处地址冲突`}
        conflicts={conflictData}
        onClose={() => setConflictAlertOpen(false)}
        footerText="请先解决所有冲突后再导出Excel"
      />
    </div>
  );
};
