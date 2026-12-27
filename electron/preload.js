const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  showSaveDialog: (options) => ipcRenderer.invoke('showSaveDialog', options),
  writeFile: (filePath, data) => ipcRenderer.invoke('writeFile', filePath, data),
  createConfigBackup: (projectName, content) => ipcRenderer.invoke('createConfigBackup', projectName, content),
  getAppPath: (type) => ipcRenderer.invoke('getAppPath', type),
  createDetectorLog: (content) => ipcRenderer.invoke('createDetectorLog', content),
  openDetectorLog: (fileName) => ipcRenderer.invoke('openDetectorLog', fileName),
  createStep7Log: (category, content) => ipcRenderer.invoke('createStep7Log', category, content),
  openStep7Log: (category, fileName) => ipcRenderer.invoke('openStep7Log', category, fileName),
  events: {
    save: (id, content) => ipcRenderer.invoke('events:save', id, content),
    list: () => ipcRenderer.invoke('events:list'),
    read: (id) => ipcRenderer.invoke('events:read', id),
    remove: targets => ipcRenderer.invoke('events:remove', targets),
    openFolder: () => ipcRenderer.invoke('events:openFolder'),
  },
  isElectron: true
});
