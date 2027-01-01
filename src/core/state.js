'use strict';
// 安装状态持久化：~/.langup/state.json
const fs = require('fs');
const path = require('path');

function loadState(root) {
  const p = path.join(root, 'state.json');
  if (fs.existsSync(p)) {
    try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
    catch { /* 损坏则重置 */ }
  }
  return { version: 1, toolchains: {} };
}

function saveState(root, state) {
  fs.mkdirSync(root, { recursive: true });
  const p = path.join(root, 'state.json');
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, p);
}

module.exports = { loadState, saveState };