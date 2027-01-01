'use strict';
// 开发工具：离屏渲染界面并截图，便于预览/回归。
// 运行: node scripts/preview-shot.js [out.png] [dark|light]
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'preview.png'));
const theme = process.argv[3] === 'dark' ? 'dark' : (process.argv[3] === 'light' ? 'light' : null);

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1120, height: 780, show: false,
    backgroundColor: theme === 'dark' ? '#000000' : '#fbfbfd',
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
  win.webContents.once('did-finish-load', async () => {
    if (theme) {
      // 隐藏窗口不产生合成帧，CSS 过渡会停在起点；截图时直接禁用过渡/动画，确保拿到终态配色。
      await win.webContents.executeJavaScript(`
        localStorage.setItem('langup-theme', ${JSON.stringify(theme)});
        const s = document.createElement('style');
        s.textContent = '*{transition:none!important;animation:none!important}';
        document.head.appendChild(s);
        document.documentElement.dataset.theme = ${JSON.stringify(theme)};
      `);
    }
    await new Promise((r) => setTimeout(r, 900)); // 等待演示数据渲染
    const bg = await win.webContents.executeJavaScript('getComputedStyle(document.body).backgroundColor');
    console.log('theme=' + (theme || 'auto') + ' body背景=' + bg);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(out, img.toPNG());
    console.log('截图已保存: ' + out);
    app.quit();
  });
});