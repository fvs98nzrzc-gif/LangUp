'use strict';
// 平台检测：归一化操作系统与 CPU 架构，确定默认安装根目录。
const os = require('os');
const path = require('path');

function detectOS() {
  const p = process.platform;
  if (p === 'win32') return 'windows';
  if (p === 'darwin') return 'macos';
  if (p === 'linux') return 'linux';
  throw new Error('不支持的操作系统: ' + p);
}

function detectArch() {
  const a = process.arch; // x64 / arm64 / ia32 ...
  if (a === 'x64') return 'x64';
  if (a === 'arm64') return 'arm64';
  throw new Error('不支持的 CPU 架构: ' + a);
}

function defaultRoot() {
  return process.env.LANGUP_ROOT || path.join(os.homedir(), '.langup');
}

function platformLabel() {
  const osName = { windows: 'Windows', macos: 'macOS', linux: 'Linux' }[detectOS()];
  return `${osName} · ${detectArch()}`;
}

module.exports = { detectOS, detectArch, defaultRoot, platformLabel };