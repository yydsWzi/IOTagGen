import type { CleanupTarget, EventListing } from './eventTypes';
import { recordEvent } from './appEvents';

interface SaveDialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: { name: string; extensions: string[] }[];
}

interface SaveDialogReturnValue {
  canceled: boolean;
  filePath?: string;
}

export interface DetectorLogReference {
  fileName: string;
  filePath?: string;
  browserUrl?: string;
}

export type Step7LogCategory = 'db-io' | 'db-det' | 'db-udt' | 'fc-det' | 'fc-emo' | 'fc-lau' | 'fc-ge' | 'fc-vg' | 'fc-ptht';
export type ToolLogCategory = Step7LogCategory | 'signal-cable' | 'io-reserve';

export interface ElectronAPI {
  showSaveDialog: (options: SaveDialogOptions) => Promise<SaveDialogReturnValue>;
  writeFile: (filePath: string, data: Uint8Array | string) => Promise<boolean>;
  createConfigBackup: (projectName: string, content: string) => Promise<{ fileName: string; filePath: string }>;
  getAppPath: (type: string) => Promise<string>;
  createDetectorLog: (content: string) => Promise<{ fileName: string; filePath: string }>;
  openDetectorLog: (fileName: string) => Promise<boolean>;
  createStep7Log: (category: ToolLogCategory, content: string) => Promise<{ fileName: string; filePath: string }>;
  openStep7Log: (category: ToolLogCategory, fileName: string) => Promise<boolean>;
  events?: {
    save: (id: string, content: string) => Promise<void>;
    list: () => Promise<EventListing>;
    read: (id: string) => Promise<string>;
    remove: (targets: CleanupTarget[]) => Promise<string[]>;
    openFolder: () => Promise<void>;
  };
  isElectron: boolean;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export const isElectron = (): boolean => {
  return !!(window.electronAPI && window.electronAPI.isElectron);
};

export const showSaveDialog = async (options: {
  title?: string;
  defaultPath?: string;
  filters?: { name: string; extensions: string[] }[];
}): Promise<string | null> => {
  if (!isElectron()) {
    return null;
  }

  const result = await window.electronAPI.showSaveDialog({
    title: options.title,
    defaultPath: options.defaultPath,
    filters: options.filters
  });

  return result.canceled ? null : result.filePath || null;
};

export const writeFile = async (filePath: string, data: Uint8Array | string): Promise<boolean> => {
  if (!isElectron()) {
    return false;
  }

  return window.electronAPI.writeFile(filePath, data);
};

export const createConfigBackup = async (projectName: string, content: string): Promise<{ fileName: string; filePath: string }> => {
  if (!isElectron()) throw new Error('当前环境不支持桌面配置备份');
  return window.electronAPI.createConfigBackup(projectName, content);
};

export const getAppPath = async (type: string): Promise<string | null> => {
  if (!isElectron()) {
    return null;
  }

  return window.electronAPI.getAppPath(type);
};

export const createDetectorLog = async (content: string): Promise<DetectorLogReference> => {
  if (!isElectron()) recordEvent('侦测器 FC 处理报告', 'completed', '已生成侦测器 FC 详细处理报告。', { report: content }, 'STEP7/侦测器 FC');
  if (isElectron()) return window.electronAPI.createDetectorLog(content);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 17);
  const fileName = `DET_FC_${stamp}.txt`;
  const browserUrl = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  downloadFile(new Blob([content], { type: 'text/plain;charset=utf-8' }), fileName);
  return { fileName, browserUrl };
};

export const openDetectorLog = async (log: DetectorLogReference): Promise<void> => {
  if (isElectron()) {
    await window.electronAPI.openDetectorLog(log.fileName);
    return;
  }
  if (log.browserUrl) window.open(log.browserUrl, '_blank', 'noopener,noreferrer');
};

export const createToolLog = async (category: ToolLogCategory, content: string): Promise<DetectorLogReference> => {
  if (!isElectron()) recordEvent('工具处理报告', 'info', category, { category, report: content });
  if (isElectron()) return window.electronAPI.createStep7Log(category, content);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 17);
  const prefix = category === 'io-reserve' ? 'IO_RESERVE_'
    : category === 'signal-cable' ? 'SIGNAL_CABLE_' : `STEP7_${category}_`;
  const fileName = `${prefix}${stamp}.txt`;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const browserUrl = URL.createObjectURL(blob);
  downloadFile(blob, fileName);
  return { fileName, browserUrl };
};

export const openToolLog = async (category: ToolLogCategory, log: DetectorLogReference): Promise<void> => {
  if (isElectron()) {
    await window.electronAPI.openStep7Log(category, log.fileName);
    return;
  }
  if (log.browserUrl) window.open(log.browserUrl, '_blank', 'noopener,noreferrer');
};

export const downloadFile = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
