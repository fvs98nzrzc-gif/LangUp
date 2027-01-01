'use strict';
// 系统包管理器探测与安装/卸载（Linux 各发行版 + macOS Homebrew）。
const { spawnSync } = require('child_process');

const MANAGERS = [
  ['apt', 'apt-get', ['install', '-y']],
  ['dnf', 'dnf', ['install', '-y']],
  ['yum', 'yum', ['install', '-y']],
  ['pacman', 'pacman', ['-S', '--noconfirm', '--needed']],
  ['zypper', 'zypper', ['install', '-y']],
  ['apk', 'apk', ['add']],
];
const REMOVE = {
  apt: ['apt-get', 'remove', '-y'], dnf: ['dnf', 'remove', '-y'], yum: ['yum', 'remove', '-y'],
  pacman: ['pacman', '-R', '--noconfirm'], zypper: ['zypper', 'remove', '-y'], apk: ['apk', 'del'],
};

function which(exe) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [exe], { encoding: 'utf8' });
  return r.status === 0;
}
function detectPackageManager() {
  for (const [key, exe, args] of MANAGERS) if (which(exe)) return { key, base: [exe, ...args] };
  return null;
}
function needsSudo() {
  return typeof process.geteuid === 'function' && process.geteuid() !== 0 && which('sudo');
}

module.exports = { detectPackageManager, needsSudo, REMOVE, which };