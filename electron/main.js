const { app, BrowserWindow, dialog, ipcMain, shell, screen } = require('electron');
const { setMenu } = require('./menu');
const path = require('path');
const fs = require('fs');

let mainWindow;
const WINDOW_STATE_FILE = 'window-state.json';

function defaultBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(1200, Math.max(1, area.width - 32));
  const height = Math.min(800, Math.max(1, area.height - 32));
  return {
    x: area.x + Math.floor((area.width - width) / 2),
    y: area.y + Math.floor((area.height - height) / 2),
    width, height,
  };
}

function resetWindow(window) {
  if (window.isDestroyed()) return;
  if (window.isFullScreen()) {
    window.once('leave-full-screen', () => resetWindow(window));
    window.setFullScreen(false);
    return;
  }
  if (window.isMinimized()) window.restore();
  if (window.isMaximized()) window.unmaximize();
  window.setBounds(defaultBounds());
  window.webContents.setZoomFactor(1);
  window.focus();
  saveWindowState(window);
}

function getWindowState() {
  try {
    const statePath = path.join(app.getPath('userData'), WINDOW_STATE_FILE);
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    // 仅有正文可见时，用户仍无法拖动标题栏或操作窗口按钮。
    const visible = [state.x, state.y, state.width, state.height].every(Number.isInteger)
      && state.width > 0 && state.height > 0
      && screen.getAllDisplays().some(({ workArea }) =>
        state.x >= workArea.x && state.y >= workArea.y
        && state.x + state.width <= workArea.x + workArea.width
        && state.y + state.height <= workArea.y + workArea.height);
    return visible ? state : { ...defaultBounds(), maximized: state.maximized === true };
  } catch {
    // The first launch has no saved state.
  }
  return null;
}

function saveWindowState(window) {
  if (window.isDestroyed()) return;
  const bounds = window.getNormalBounds();
  const state = { ...bounds, maximized: window.isMaximized() };
  const statePath = path.join(app.getPath('userData'), WINDOW_STATE_FILE);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state), 'utf8');
}

function createWindow() {
  const savedState = getWindowState();
  const { x, y, width, height } = savedState ?? defaultBounds();
  mainWindow = new BrowserWindow({
    x, y, width, height,
    icon: path.join(__dirname, '../build', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (savedState?.maximized || !savedState) mainWindow.maximize();
  mainWindow.on('close', () => saveWindowState(mainWindow));

  // 设置中文菜单
  setMenu(mainWindow, resetWindow);

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/renderer', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('showSaveDialog', async (event, options) => {
  const result = await dialog.showSaveDialog(mainWindow, options);
  return result;
});

ipcMain.handle('writeFile', async (event, filePath, data) => {
  return new Promise((resolve, reject) => {
    fs.writeFile(filePath, data, (err) => {
      if (err) {
        reject(err);
      } else {
        resolve(true);
      }
    });
  });
});

ipcMain.handle('createConfigBackup', async (_event, requestedProjectName, content) => {
  const projectName = String(requestedProjectName || 'plc-config')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '') || 'plc-config';
  const safeProjectName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(projectName)
    ? `${projectName}_`
    : projectName;
  const now = new Date();
  const timestamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}_${String(now.getMilliseconds()).padStart(3, '0')}`;
  const backupDirectory = path.join(path.dirname(app.getPath('exe')), 'config-backups');
  await fs.promises.mkdir(backupDirectory, { recursive: true });
  const baseFileName = `${safeProjectName}_config_${timestamp}`;
  let suffix = 0;
  while (true) {
    const fileName = `${baseFileName}${suffix ? `_${suffix}` : ''}.json`;
    const filePath = path.join(backupDirectory, fileName);
    try {
      await fs.promises.writeFile(filePath, String(content), { encoding: 'utf8', flag: 'wx' });
      return { fileName, filePath };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      suffix += 1;
    }
  }
});

ipcMain.handle('getAppPath', (event, type) => {
  return app.getPath(type);
});

ipcMain.handle('createDetectorLog', async (_event, content) => {
  const logDirectory = path.join(app.getPath('userData'), 'logs', 'detector-fc');
  await fs.promises.mkdir(logDirectory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 17);
  const fileName = `DET_FC_${timestamp}.txt`;
  const filePath = path.join(logDirectory, fileName);
  await fs.promises.writeFile(filePath, String(content), 'utf8');
  return { fileName, filePath };
});

ipcMain.handle('openDetectorLog', async (_event, requestedName) => {
  const fileName = path.basename(String(requestedName || ''));
  if (fileName !== requestedName || !/^DET_FC_\d+\.txt$/i.test(fileName)) {
    throw new Error('日志文件名无效');
  }
  const logPath = path.join(app.getPath('userData'), 'logs', 'detector-fc', fileName);
  if (!fs.existsSync(logPath)) throw new Error('找不到对应的 DET 日志文件');
  const openError = await shell.openPath(logPath);
  if (openError) throw new Error(openError);
  return true;
});

const step7LogCategories = new Set(['db-io', 'db-det', 'db-udt', 'fc-det', 'fc-emo', 'fc-lau', 'fc-ge', 'fc-vg', 'fc-ptht']);
function getToolLogLocation(category) {
  const root = path.join(app.getPath('userData'), 'logs');
  if (category === 'signal-cable') return { directory: path.join(root, category), prefix: 'SIGNAL_CABLE_' };
  if (category === 'io-reserve') return { directory: path.join(root, category), prefix: 'IO_RESERVE_' };
  if (!step7LogCategories.has(category)) throw new Error('日志类别无效');
  return { directory: path.join(root, 'step7', category), prefix: `STEP7_${category}_` };
}

ipcMain.handle('createStep7Log', async (_event, category, content) => {
  const { directory, prefix } = getToolLogLocation(category);
  await fs.promises.mkdir(directory, { recursive: true });
  const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 17);
  for (let suffix = 0; ; suffix += 1) {
    const fileName = `${prefix}${timestamp}${suffix ? `_${suffix}` : ''}.txt`;
    const filePath = path.join(directory, fileName);
    try {
      await fs.promises.writeFile(filePath, String(content), { encoding: 'utf8', flag: 'wx' });
      return { fileName, filePath };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
});

ipcMain.handle('openStep7Log', async (_event, category, requestedName) => {
  const { directory, prefix } = getToolLogLocation(category);
  const fileName = path.basename(String(requestedName || ''));
  if (fileName !== requestedName || !fileName.startsWith(prefix) || !/^\d+(?:_\d+)?\.txt$/i.test(fileName.slice(prefix.length))) {
    throw new Error('日志文件名无效');
  }
  const logPath = path.join(directory, fileName);
  if (!fs.existsSync(logPath)) throw new Error('找不到对应的日志文件');
  const openError = await shell.openPath(logPath);
  if (openError) throw new Error(openError);
  return true;
});

if (process.platform === 'win32') {
  app.setAppUserModelId('com.example.plc-io-tool');
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
