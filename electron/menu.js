const { Menu, BrowserWindow, app, shell } = require('electron');

const isMac = process.platform === 'darwin';

function buildMenu(mainWindow, resetWindow) {
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: '文件',
      submenu: [
        {
          label: '重新加载',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.webContents?.reload(),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        {
          label: '复位窗口页面',
          accelerator: 'CmdOrCtrl+Alt+Home',
          click: () => resetWindow(mainWindow),
        },
        { role: 'resetZoom', label: '重置缩放' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于',
          click: () => {
            const { dialog } = require('electron');
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: '关于 PLC IO工具',
              message: 'PLC IO工具',
              detail: `版本: ${app.getVersion()}`,
            });
          },
        },
      ],
    },
  ];

  // 给所有 submenu 的 role 项也加上中文 label（Electron 的 role 会自动设置 label，但中文覆盖优先）
  function applyChineseLabels(menuItems) {
    for (const item of menuItems) {
      if (item.role && !item.label) {
        const roleLabels = {
          undo: '撤销', redo: '重做', cut: '剪切', copy: '复制',
          paste: '粘贴', selectAll: '全选', reload: '重新加载',
          forceReload: '强制重新加载', toggleDevTools: '开发者工具',
          resetZoom: '重置缩放', zoomIn: '放大', zoomOut: '缩小',
          togglefullscreen: '全屏', quit: '退出', close: '关闭窗口',
        };
        if (roleLabels[item.role]) item.label = roleLabels[item.role];
      }
      if (item.submenu) applyChineseLabels(item.submenu);
    }
  }
  applyChineseLabels(template);

  return Menu.buildFromTemplate(template);
}

function setMenu(mainWindow, resetWindow) {
  Menu.setApplicationMenu(buildMenu(mainWindow, resetWindow));
}

module.exports = { setMenu };
