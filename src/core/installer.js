'use strict';
// 安装/卸载编排：archive / rustup / installer / system 四种策略。
// 通过 emit(event, data) 向外抛出进度、阶段与日志，供 GUI 或 CLI 消费。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

const { TOOLCHAINS, resolveSpec, rustupSpec } = require('./registry');
const { downloadFile } = require('./net');
const { extractArchive, effectiveRoot } = require('./extract');
const { saveState } = require('./state');
const { syncEnv } = require('./pathenv');
const { detectPackageManager, needsSudo, REMOVE } = require('./pkgmanager');

const noop = () => {};

// 流式执行命令，逐行回调日志；返回退出码。
function runStreaming(cmd, args, emit, opts = {}) {
  return new Promise((resolve, reject) => {
    emit('log', `$ ${cmd} ${args.join(' ')}`);
    const child = spawn(cmd, args, { shell: false, ...opts });
    let buf = '';
    const onData = (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (line.trim()) emit('log', line);
      }
    };
    child.stdout && child.stdout.on('data', onData);
    child.stderr && child.stderr.on('data', onData);
    child.on('error', reject);
    child.on('close', (code) => { if (buf.trim()) emit('log', buf.trim()); resolve(code); });
  });
}

async function installSystem(name, plat, osName, emit) {
  if (osName === 'macos') {
    const { which } = require('./pkgmanager');
    if (which('brew')) {
      const pkgs = plat.brew || [];
      const code = await runStreaming('brew', ['install', ...pkgs], emit);
      if (code !== 0) throw new Error('Homebrew 安装失败');
      const prefix = spawnSync('brew', ['--prefix'], { encoding: 'utf8' }).stdout.trim();
      return { kind: 'system', version: 'system', binDirs: [path.join(prefix, 'bin')], packages: pkgs, manager: 'brew' };
    }
    if (plat.fallback === 'xcode-clt') {
      if (which('clang')) return { kind: 'system', version: 'xcode-clt', binDirs: [], manager: 'xcode' };
      spawnSync('xcode-select', ['--install'], { stdio: 'ignore' });
      throw new Error('已触发 Xcode Command Line Tools 安装弹窗，请在弹窗中完成后重试');
    }
    throw new Error('macOS 上安装该工具链需要 Homebrew，请先安装: https://brew.sh');
  }
  const pm = detectPackageManager();
  if (!pm) throw new Error('未识别的系统包管理器（支持 apt/dnf/yum/pacman/zypper/apk）');
  const pkgs = plat[pm.key] || plat[{ yum: 'dnf' }[pm.key] || pm.key];
  if (!pkgs) throw new Error(`包管理器 ${pm.key} 没有 ${name} 的预置包列表`);
  let cmd = pm.base[0], args = [...pm.base.slice(1), ...pkgs];
  if (needsSudo()) { args = [cmd, ...args]; cmd = 'sudo'; }
  const code = await runStreaming(cmd, args, emit);
  if (code !== 0) throw new Error('系统包安装失败（可能需要管理员权限）');
  return { kind: 'system', version: 'system', binDirs: [], packages: pkgs, manager: pm.key };
}

async function uninstallSystem(entry, emit) {
  const { manager, packages = [] } = entry;
  if (!packages.length) { emit('log', '该系统组件无需卸载'); return; }
  let cmd, args;
  if (manager === 'brew') { cmd = 'brew'; args = ['uninstall', ...packages]; }
  else {
    const base = REMOVE[manager];
    if (!base) { emit('log', `未知包管理器 ${manager}，请手动卸载: ${packages.join(' ')}`); return; }
    cmd = base[0]; args = [...base.slice(1), ...packages];
    if (needsSudo()) { args = [cmd, ...args]; cmd = 'sudo'; }
  }
  await runStreaming(cmd, args, emit);
}

async function installOne(name, ctx) {
  const { root, state, osName, arch, want = null, force = false, fromFile = null } = ctx;
  const emit = ctx.emit || noop;
  if (!TOOLCHAINS[name]) throw new Error('未知工具链: ' + name);
  if (state.toolchains[name] && !force) {
    emit('log', `${name} 已安装 (${state.toolchains[name].version})，跳过`);
    return state.toolchains[name];
  }
  if (state.toolchains[name] && force) await uninstallOne(name, { ...ctx, emit });

  const plat = TOOLCHAINS[name][osName];
  const kind = plat.kind;
  emit('phase', { name, phase: 'prepare', label: '准备' });
  emit('log', `安装 ${name} (${TOOLCHAINS[name].desc}) — 策略 ${kind}`);
  const entry = { installedAt: new Date().toISOString(), os: osName, arch };
  const cacheDir = path.join(root, 'cache');

  if (kind === 'system') {
    Object.assign(entry, await installSystem(name, plat, osName, emit));
  } else if (kind === 'rustup') {
    const spec = rustupSpec(osName, arch);
    const exe = fromFile || path.join(cacheDir, spec.filename);
    if (!fromFile) {
      emit('phase', { name, phase: 'download', label: '下载' });
      await downloadFile(spec.url, exe, { onProgress: (p) => emit('progress', { name, ...p }) });
    }
    if (osName !== 'windows') fs.chmodSync(exe, 0o755);
    emit('phase', { name, phase: 'install', label: '安装' });
    const code = await runStreaming(exe, ['-y', '--no-modify-path', '--default-toolchain', 'stable', '--profile', 'minimal'], emit);
    if (code !== 0) throw new Error('rustup 安装失败');
    Object.assign(entry, { kind: 'rustup', version: 'stable', binDirs: [path.join(os.homedir(), '.cargo', 'bin')] });
  } else if (kind === 'installer') {
    const spec = await resolveSpec(name, osName, arch, want);
    const exe = fromFile || path.join(cacheDir, spec.filename);
    if (!fromFile) {
      emit('phase', { name, phase: 'download', label: '下载' });
      await downloadFile(spec.url, exe, { sha256: spec.sha256, onProgress: (p) => emit('progress', { name, ...p }) });
    }
    const dest = path.join(root, 'toolchains', `${name}-${spec.version}`);
    emit('phase', { name, phase: 'install', label: '安装' });
    let args;
    if (name === 'clang') args = ['/S', '/D=' + dest];
    else args = ['/quiet', 'InstallAllUsers=0', 'PrependPath=0', 'Include_test=0', 'TargetDir=' + dest];
    const code = await runStreaming(exe, args, emit);
    if (code !== 0) throw new Error('安装程序执行失败');
    const binDir = plat.binRel ? path.join(dest, plat.binRel) : dest;
    if (!fs.existsSync(binDir)) throw new Error('安装程序未生成预期目录: ' + binDir);
    Object.assign(entry, { kind: 'installer', version: spec.version, dir: dest, binDirs: [binDir], installer: exe, sourceUrl: spec.url });
  } else { // archive
    const spec = await resolveSpec(name, osName, arch, want);
    const archive = fromFile || path.join(cacheDir, spec.filename || path.basename(spec.url));
    if (!fromFile) {
      emit('phase', { name, phase: 'download', label: '下载' });
      emit('log', `版本 ${spec.version}，下载 ${spec.url}`);
      await downloadFile(spec.url, archive, { sha256: spec.sha256, onProgress: (p) => emit('progress', { name, ...p }) });
    } else {
      emit('log', '使用本地包: ' + archive);
    }
    const dest = path.join(root, 'toolchains', `${name}-${spec.version}`);
    emit('phase', { name, phase: 'extract', label: '解压' });
    if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
    extractArchive(archive, dest);
    const base = plat.stripRoot === false ? dest : effectiveRoot(dest);
    const binDir = plat.binRel ? path.join(base, plat.binRel) : base;
    if (!fs.existsSync(binDir)) throw new Error('解压后未找到 bin 目录: ' + binDir);
    if (!fromFile) fs.rmSync(archive, { force: true });
    Object.assign(entry, { kind: 'archive', version: spec.version, dir: dest, binDirs: [binDir], sourceUrl: spec.url });
  }

  emit('phase', { name, phase: 'env', label: '配置 PATH' });
  state.toolchains[name] = entry;
  saveState(root, state);
  syncEnv(root, state);
  emit('phase', { name, phase: 'done', label: '完成' });
  emit('log', `${name} ${entry.version || ''} 安装完成`);
  return entry;
}

async function uninstallOne(name, ctx) {
  const { root, state } = ctx;
  const emit = ctx.emit || noop;
  const entry = state.toolchains[name];
  if (!entry) { emit('log', `${name} 未安装`); return; }
  const kind = entry.kind;
  if (kind === 'archive') {
    if (entry.dir && entry.dir.startsWith(root) && fs.existsSync(entry.dir)) fs.rmSync(entry.dir, { recursive: true, force: true });
  } else if (kind === 'installer') {
    if (name === 'clang' && entry.dir) {
      const un = path.join(entry.dir, 'Uninstall.exe');
      if (fs.existsSync(un)) spawnSync(un, ['/S'], { stdio: 'ignore' });
    } else if (name === 'python' && entry.installer && fs.existsSync(entry.installer)) {
      spawnSync(entry.installer, ['/uninstall', '/quiet'], { stdio: 'ignore' });
    }
    if (entry.dir && entry.dir.startsWith(root) && fs.existsSync(entry.dir)) fs.rmSync(entry.dir, { recursive: true, force: true });
  } else if (kind === 'rustup') {
    const rustup = path.join(os.homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'rustup.exe' : 'rustup');
    if (fs.existsSync(rustup)) await runStreaming(rustup, ['self', 'uninstall', '-y'], emit);
  } else if (kind === 'system') {
    await uninstallSystem(entry, emit);
  }
  delete state.toolchains[name];
  saveState(root, state);
  syncEnv(root, state);
  emit('log', `${name} 已卸载`);
}

// 版本探测：在注册 bin 目录下执行 probe 命令。
function probeVersion(binDirs, probe) {
  const env = { ...process.env };
  if (binDirs && binDirs.length) env.PATH = binDirs.join(path.delimiter) + path.delimiter + (env.PATH || '');
  const r = spawnSync(probe[0], probe.slice(1), { encoding: 'utf8', env, timeout: 20000, shell: process.platform === 'win32' });
  if (r.error || r.status === null) return null;
  const out = ((r.stdout || '') + '\n' + (r.stderr || '')).trim().split('\n').filter(Boolean);
  return out[0] || null;
}

module.exports = { installOne, uninstallOne, probeVersion, runStreaming };