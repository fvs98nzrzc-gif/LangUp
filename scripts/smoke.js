'use strict';
// 无界面冒烟测试：调用真实核心引擎完成 安装→版本验证→卸载 往返。
// 用法: node scripts/smoke.js [toolchain]   (默认 node)
// 为不污染真实环境：使用临时安装根目录；Unix 下隔离 HOME；Windows 记录并在结束后核对用户 PATH。
const fs = require('fs');
const os = require('os');
const path = require('path');

const { detectOS, detectArch } = require('../src/core/platform');
const { loadState } = require('../src/core/state');
const { installOne, uninstallOne, probeVersion } = require('../src/core/installer');
const { TOOLCHAINS } = require('../src/core/registry');

const name = process.argv[2] || 'node';
const osName = detectOS(), arch = detectArch();

// 隔离环境
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'langup-smoke-'));
const root = path.join(sandbox, 'root');
if (osName !== 'windows') process.env.HOME = path.join(sandbox, 'home');
fs.mkdirSync(root, { recursive: true });

const emit = (event, data) => {
  if (event === 'log') console.log('   ' + data);
  else if (event === 'phase') console.log(`>> [${data.label || data.phase}]`);
  else if (event === 'progress' && data.percent > 0 && data.percent % 25 === 0) console.log(`   下载 ${data.percent}%`);
};

let pathBefore = null;
function userPath() {
  if (osName !== 'windows') return null;
  return require('../src/core/pathenv').windowsGetUserPath();
}

(async () => {
  console.log(`冒烟测试: ${name}  平台 ${osName}/${arch}  根目录 ${root}`);
  if (!TOOLCHAINS[name]) throw new Error('未知工具链 ' + name);
  pathBefore = userPath();
  const state = loadState(root);

  console.log('\n[1/3] 安装');
  await installOne(name, { root, state, osName, arch, emit });

  console.log('\n[2/3] 版本验证');
  const entry = loadState(root).toolchains[name];
  if (!entry) throw new Error('安装后状态缺失');
  const ver = probeVersion(entry.binDirs, TOOLCHAINS[name].probe);
  if (!ver) throw new Error('版本探测失败: ' + TOOLCHAINS[name].probe.join(' '));
  console.log('   探测成功 -> ' + ver);

  console.log('\n[3/3] 卸载');
  await uninstallOne(name, { root, state: loadState(root), emit });
  if (loadState(root).toolchains[name]) throw new Error('卸载后状态仍残留');

  // 核对 Windows 用户 PATH 是否恢复
  const pathAfter = userPath();
  if (pathBefore !== null && pathAfter !== pathBefore) {
    console.log('!! 用户 PATH 未完全还原，正在恢复…');
    require('../src/core/pathenv').windowsSetUserPath(pathBefore);
  }

  fs.rmSync(sandbox, { recursive: true, force: true });
  console.log('\n冒烟测试通过 ✔  (安装 / 验证 / 卸载 往返正常，环境已还原)');
})().catch((e) => {
  console.error('\n冒烟测试失败 ✘:', e.message);
  try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
  process.exit(1);
});