'use strict';
// 核心引擎单元测试（node:test，离线、不触网）。运行: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const AdmZip = require('adm-zip');

const R = require('../src/core/registry');
const { mergePath, upsertBlock, RC_BEGIN, RC_END } = require('../src/core/pathenv');
const { loadState, saveState } = require('../src/core/state');
const { extractArchive, effectiveRoot } = require('../src/core/extract');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'langup-test-'));

// ---- Go ----
const goFixture = [
  { version: 'go1.23.4', files: [
    { filename: 'go1.23.4.windows-amd64.zip', os: 'windows', arch: 'amd64', kind: 'archive', sha256: 'abc' },
    { filename: 'go1.23.4.linux-arm64.tar.gz', os: 'linux', arch: 'arm64', kind: 'archive', sha256: 'def' },
    { filename: 'go1.23.4.src.tar.gz', os: '', arch: '', kind: 'source' },
  ] },
  { version: 'go1.22.5', files: [ { filename: 'go1.22.5.windows-amd64.zip', os: 'windows', arch: 'amd64', kind: 'archive', sha256: 'old' } ] },
];
test('pickGoFile 选择最新匹配平台/架构的归档', () => {
  const s = R.pickGoFile(goFixture, 'windows', 'x64');
  assert.strictEqual(s.version, '1.23.4');
  assert.strictEqual(s.sha256, 'abc');
  assert.ok(s.url.endsWith('go1.23.4.windows-amd64.zip'));
});
test('pickGoFile 指定版本与 arm64', () => {
  assert.strictEqual(R.pickGoFile(goFixture, 'windows', 'x64', '1.22.5').sha256, 'old');
  assert.strictEqual(R.pickGoFile(goFixture, 'linux', 'arm64').filename, 'go1.23.4.linux-arm64.tar.gz');
});
test('pickGoFile 无匹配时抛错', () => {
  assert.throws(() => R.pickGoFile(goFixture, 'macos', 'x64'));
});

// ---- Node ----
const nodeFixture = [
  { version: 'v23.5.0', lts: false },
  { version: 'v22.12.0', lts: 'Jod' },
  { version: 'v20.18.1', lts: 'Iron' },
];
test('pickNodeVersion 默认最新 LTS', () => {
  assert.strictEqual(R.pickNodeVersion(nodeFixture), 'v22.12.0');
});
test('pickNodeVersion 指定版本 / 非 LTS', () => {
  assert.strictEqual(R.pickNodeVersion(nodeFixture, '20.18.1'), 'v20.18.1');
  assert.strictEqual(R.pickNodeVersion(nodeFixture, null, false), 'v23.5.0');
});
test('nodeSpec 各平台文件名与扩展名', () => {
  assert.strictEqual(R.nodeSpec('v22.12.0', 'windows', 'x64').filename, 'node-v22.12.0-win-x64.zip');
  assert.strictEqual(R.nodeSpec('v22.12.0', 'linux', 'arm64').filename, 'node-v22.12.0-linux-arm64.tar.xz');
  assert.strictEqual(R.nodeSpec('v22.12.0', 'macos', 'arm64').filename, 'node-v22.12.0-darwin-arm64.tar.gz');
});
test('parseShasums 命中与未命中', () => {
  const txt = 'aaa111  node-v22.12.0-win-x64.zip\nbbb222  other.tar.gz\n';
  assert.strictEqual(R.parseShasums(txt, 'node-v22.12.0-win-x64.zip'), 'aaa111');
  assert.strictEqual(R.parseShasums(txt, 'missing'), null);
});

// ---- Zig ----
const zigFixture = {
  master: { 'x86_64-windows': { tarball: 'https://x/master.zip' } },
  '0.13.0': { 'x86_64-windows': { tarball: 'https://x/0.13.zip', shasum: 's13' } },
  '0.14.1': { 'x86_64-windows': { tarball: 'https://x/0.14.zip', shasum: 's14' }, 'aarch64-macos': { tarball: 'https://x/m.zip' } },
};
test('pickZig 选最新稳定版并排除 master', () => {
  const s = R.pickZig(zigFixture, 'windows', 'x64');
  assert.strictEqual(s.version, '0.14.1');
  assert.strictEqual(s.sha256, 's14');
});
test('pickZig 目标平台映射与指定版本', () => {
  assert.strictEqual(R.pickZig(zigFixture, 'macos', 'arm64').url, 'https://x/m.zip');
  assert.strictEqual(R.pickZig(zigFixture, 'windows', 'x64', '0.13.0').sha256, 's13');
});

// ---- Temurin ----
test('pickTemurin 取 JDK 包', () => {
  const s = R.pickTemurin([ { binary: { image_type: 'jdk', package: { link: 'https://jdk', checksum: 'ck' } }, release_name: 'jdk-21.0.5+11' } ]);
  assert.strictEqual(s.url, 'https://jdk');
  assert.strictEqual(s.sha256, 'ck');
  assert.strictEqual(s.version, 'jdk-21.0.5+11');
});

// ---- WinLibs / LLVM ----
test('pickWinlibsAsset 优先无 LLVM 的小包', () => {
  const rel = { assets: [
    { name: 'winlibs-x86_64-posix-seh-gcc-14.2.0-llvm-19-mingw-w64ucrt-12-r1.zip', size: 900, browser_download_url: 'u-llvm' },
    { name: 'winlibs-x86_64-posix-seh-gcc-14.2.0-mingw-w64ucrt-12-r1.zip', size: 300, browser_download_url: 'u-gcc' },
  ] };
  const s = R.pickWinlibsAsset(rel, 'x64');
  assert.strictEqual(s.url, 'u-gcc');
  assert.strictEqual(s.version, '14.2.0');
});
test('pickWinlibsAsset arm64 抛错', () => {
  assert.throws(() => R.pickWinlibsAsset({ assets: [] }, 'arm64'));
});
test('pickLlvmAsset 选 win64 安装包', () => {
  const rel = { assets: [ { name: 'LLVM-19.1.7-win64.exe', browser_download_url: 'u' } ] };
  const s = R.pickLlvmAsset(rel, 'x64');
  assert.strictEqual(s.version, '19.1.7');
  assert.strictEqual(s.url, 'u');
});

// ---- Python / Rust ----
test('pythonLatest 跳过 EOL', () => {
  assert.strictEqual(R.pythonLatest([ { latest: '3.13.1', eol: false }, { latest: '3.8.20', eol: true } ]), '3.13.1');
});
test('pythonSpec 架构后缀', () => {
  assert.ok(R.pythonSpec('3.13.1', 'x64').filename.endsWith('amd64.exe'));
  assert.ok(R.pythonSpec('3.13.1', 'arm64').filename.endsWith('arm64.exe'));
});
test('rustupSpec 三元组', () => {
  assert.ok(R.rustupSpec('windows', 'x64').url.includes('x86_64-pc-windows-msvc'));
  assert.ok(R.rustupSpec('linux', 'arm64').url.includes('aarch64-unknown-linux-gnu'));
  assert.ok(R.rustupSpec('macos', 'arm64').filename === 'rustup-init');
});

// ---- PATH 合并 ----
test('mergePath 去重且 additions 优先', () => {
  const out = mergePath('/usr/bin:/opt/bin', ['/opt/bin', '/new/bin'], ':');
  assert.strictEqual(out, '/opt/bin:/new/bin:/usr/bin');
});

// ---- rc 托管块幂等 ----
test('upsertBlock 追加与重复替换', () => {
  const a = upsertBlock('# existing\n', 'source env.sh');
  assert.ok(a.includes(RC_BEGIN) && a.includes('source env.sh'));
  const b = upsertBlock(a, 'source env.sh');
  assert.strictEqual(b.match(/>>> langup >>>/g).length, 1);
  const c = upsertBlock(b, 'source env2.sh');
  assert.ok(c.includes('source env2.sh') && !c.includes('source env.sh'));
});

// ---- 状态读写 ----
test('state 读写往返', () => {
  const root = tmp();
  const st = loadState(root);
  st.toolchains.go = { version: '1.23.4', binDirs: ['/x/go/bin'] };
  saveState(root, st);
  const back = loadState(root);
  assert.strictEqual(back.toolchains.go.version, '1.23.4');
  fs.rmSync(root, { recursive: true, force: true });
});

// ---- 解压 + effectiveRoot ----
test('extractArchive(zip) 与 effectiveRoot 单顶层目录', () => {
  const root = tmp();
  const zipPath = path.join(root, 'pkg.zip');
  const z = new AdmZip();
  z.addFile('pkg/bin/hello.txt', Buffer.from('hi'));
  z.writeZip(zipPath);
  const dest = path.join(root, 'out');
  extractArchive(zipPath, dest);
  const base = effectiveRoot(dest);
  assert.strictEqual(path.basename(base), 'pkg');
  assert.ok(fs.existsSync(path.join(base, 'bin', 'hello.txt')));
  fs.rmSync(root, { recursive: true, force: true });
});