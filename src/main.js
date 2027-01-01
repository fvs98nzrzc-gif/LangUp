'use strict';
// Electron 主进程：窗口 + IPC，把核心安装引擎的能力暴露给渲染层。
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');

const { detectOS, detectArch, defaultRoot, platformLabel } = require('./core/platform');
const { TOOLCHAINS } = require('./core/registry');
const { loadState } = require('./core/state');
const { installOne, uninstallOne, probeVersion } = require('./core/installer');
const { envScript } = require('./core/pathenv');

let win = null;
const root = defaultRoot();
const osName = detectOS();
const arch = detectArch();
const busy = new Set();

function createWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#fbfbfd',
    title: 'LangUp — 编译器工具链一键安装',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // 系统深浅色切换时同步窗口底色，避免加载瞬间闪白/闪黑
  nativeTheme.on('updated', () => {
    if (win && !win.isDestroyed()) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#000000' : '#fbfbfd');
  });
}

function snapshot() {
  const state = loadState(root);
  const items = Object.entries(TOOLCHAINS).map(([name, tc]) => {
    const entry = state.toolchains[name] || null;
    return {
      name, desc: tc.desc, badge: tc.badge, color: tc.color,
      kind: tc[osName].kind,
      installed: !!entry,
      version: entry ? entry.version : null,
      entry,
    };
  });
  return { platform: platformLabel(), osName, arch, root, items, appVersion: app.getVersion() };
}

function registerIpc() {
  ipcMain.handle('get-state', () => snapshot());

  ipcMain.handle('install', async (_e, name, opts = {}) => {
    if (busy.has(name)) return { ok: false, error: '该工具链正在处理中' };
    busy.add(name);
    const state = loadState(root);
    const emit = (event, data) => { if (win && !win.isDestroyed()) win.webContents.send('install-event', { name, event, data }); };
    try {
      const entry = await installOne(name, { root, state, osName, arch, want: opts.want || null, force: !!opts.force, emit });
      return { ok: true, entry };
    } catch (err) {
      emit('log', '错误: ' + err.message);
      emit('phase', { name, phase: 'error', label: '失败' });
      return { ok: false, error: err.message };
    } finally {
      busy.delete(name);
    }
  });

  ipcMain.handle('uninstall', async (_e, name) => {
    if (busy.has(name)) return { ok: false, error: '该工具链正在处理中' };
    busy.add(name);
    const state = loadState(root);
    const emit = (event, data) => { if (win && !win.isDestroyed()) win.webContents.send('install-event', { name, event, data }); };
    try {
      await uninstallOne(name, { root, state, emit });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    } finally {
      busy.delete(name);
    }
  });

  ipcMain.handle('doctor', () => {
    const state = loadState(root);
    const results = [];
    for (const [name, entry] of Object.entries(state.toolchains)) {
      const tc = TOOLCHAINS[name];
      const bins = entry.binDirs || [];
      const missing = bins.filter((b) => !fs.existsSync(b));
      const ver = tc ? probeVersion(bins, tc.probe) : null;
      results.push({ name, version: entry.version, kind: entry.kind, missing, probe: ver, ok: !missing.length && (!!ver || entry.kind === 'system') });
    }
    return { results, root };
  });

  ipcMain.handle('env-script', (_e, shellName) => {
    const state = loadState(root);
    return envScript(state, shellName || (osName === 'windows' ? 'powershell' : 'bash'));
  });

  ipcMain.handle('open-root', () => { fs.mkdirSync(root, { recursive: true }); shell.openPath(root); return true; });

  ipcMain.handle('confirm', async (_e, message) => {
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['取消', '继续'], defaultId: 1, cancelId: 0, message });
    return r.response === 1;
  });
}

app.whenReady().then(() => {
  registerIpc();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });