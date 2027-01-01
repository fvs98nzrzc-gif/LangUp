'use strict';
// 工具链注册表 + 版本解析。解析函数均为纯函数，便于离线单元测试。
const { httpJson, httpGet } = require('./net');

// kind: archive(下载解压) / rustup / installer(Windows 静默安装) / system(系统包管理器)
const TOOLCHAINS = {
  gcc: {
    desc: 'C/C++ 编译器 (GNU)', badge: 'GCC', color: '#5c6bc0',
    probe: ['gcc', '--version'],
    windows: { kind: 'archive', binRel: 'mingw64/bin', stripRoot: false },
    macos: { kind: 'system', brew: ['gcc'] },
    linux: { kind: 'system', apt: ['gcc', 'g++', 'make'], dnf: ['gcc', 'gcc-c++', 'make'], pacman: ['gcc', 'make'], zypper: ['gcc', 'gcc-c++', 'make'], apk: ['build-base'] },
  },
  clang: {
    desc: 'C/C++ 编译器 (LLVM/Clang)', badge: 'Cl', color: '#26a69a',
    probe: ['clang', '--version'],
    windows: { kind: 'installer', binRel: 'bin' },
    macos: { kind: 'system', brew: ['llvm'], fallback: 'xcode-clt' },
    linux: { kind: 'system', apt: ['clang'], dnf: ['clang'], pacman: ['clang'], zypper: ['clang'], apk: ['clang'] },
  },
  rust: {
    desc: 'Rust (rustup + stable)', badge: 'Rs', color: '#ef6c00',
    probe: ['rustc', '--version'],
    windows: { kind: 'rustup' }, macos: { kind: 'rustup' }, linux: { kind: 'rustup' },
  },
  go: {
    desc: 'Go 语言工具链', badge: 'Go', color: '#00add8',
    probe: ['go', 'version'],
    windows: { kind: 'archive', binRel: 'bin' }, macos: { kind: 'archive', binRel: 'bin' }, linux: { kind: 'archive', binRel: 'bin' },
  },
  node: {
    desc: 'Node.js (含 npm)', badge: 'Node', color: '#66bb6a',
    probe: ['node', '--version'],
    windows: { kind: 'archive', binRel: '' }, macos: { kind: 'archive', binRel: 'bin' }, linux: { kind: 'archive', binRel: 'bin' },
  },
  zig: {
    desc: 'Zig 编译器', badge: 'Zig', color: '#f7a41d',
    probe: ['zig', 'version'],
    windows: { kind: 'archive', binRel: '' }, macos: { kind: 'archive', binRel: '' }, linux: { kind: 'archive', binRel: '' },
  },
  java: {
    desc: 'Java (Temurin JDK 21)', badge: 'Jv', color: '#e53935',
    probe: ['java', '-version'],
    windows: { kind: 'archive', binRel: 'bin' }, macos: { kind: 'archive', binRel: 'bin' }, linux: { kind: 'archive', binRel: 'bin' },
  },
  python: {
    desc: 'Python 解释器', badge: 'Py', color: '#3776ab',
    probe: ['python', '--version'],
    windows: { kind: 'installer', binRel: '' },
    macos: { kind: 'system', brew: ['python'] },
    linux: { kind: 'system', apt: ['python3', 'python3-pip', 'python3-venv'], dnf: ['python3', 'python3-pip'], pacman: ['python', 'python-pip'], zypper: ['python3', 'python3-pip'], apk: ['python3', 'py3-pip'] },
  },
};

const archMap = (arch, table) => {
  if (!(arch in table)) throw new Error(`该工具链暂不支持架构 ${arch}`);
  return table[arch];
};
const verKey = (v) => (String(v).match(/\d+/g) || []).slice(0, 3).map(Number);

// ---- Go ----
function pickGoFile(dlJson, osName, arch, want) {
  const amap = { x64: 'amd64', arm64: 'arm64' };
  for (const rel of dlJson) {
    const ver = rel.version || '';
    if (want && ver !== 'go' + want && ver !== want) continue;
    for (const f of rel.files || []) {
      if (f.kind === 'archive' && f.os === osName && f.arch === archMap(arch, amap)) {
        return { version: ver.replace(/^go/, ''), url: 'https://go.dev/dl/' + f.filename, sha256: f.sha256 || null, filename: f.filename };
      }
    }
  }
  throw new Error(`未找到 Go ${want || 'latest'} (${osName}/${arch}) 的官方包`);
}

// ---- Node ----
function pickNodeVersion(indexJson, want, lts = true) {
  for (const rel of indexJson) {
    const v = rel.version || '';
    if (want) { if (v === want || v === 'v' + want) return v; }
    else if (!lts || rel.lts) return v;
  }
  throw new Error(`未找到 Node.js 版本 ${want || (lts ? 'LTS' : 'latest')}`);
}
function nodeSpec(version, osName, arch) {
  const omap = { windows: 'win', macos: 'darwin', linux: 'linux' };
  const o = omap[osName], a = archMap(arch, { x64: 'x64', arm64: 'arm64' });
  const ext = osName === 'windows' ? 'zip' : (osName === 'linux' ? 'tar.xz' : 'tar.gz');
  const filename = `node-${version}-${o}-${a}.${ext}`;
  return { version: version.replace(/^v/, ''), url: `https://nodejs.org/dist/${version}/${filename}`, shaUrl: `https://nodejs.org/dist/${version}/SHASUMS256.txt`, filename };
}
function parseShasums(text, filename) {
  for (const line of text.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length === 2 && parts[1].replace(/^\*/, '') === filename) return parts[0];
  }
  return null;
}

// ---- Zig ----
function pickZig(indexJson, osName, arch, want) {
  const omap = { windows: 'windows', macos: 'macos', linux: 'linux' };
  const target = `${archMap(arch, { x64: 'x86_64', arm64: 'aarch64' })}-${omap[osName]}`;
  const versions = Object.keys(indexJson).filter((k) => k !== 'master').sort((a, b) => {
    const ka = verKey(a), kb = verKey(b);
    for (let i = 0; i < 3; i++) if ((kb[i] || 0) !== (ka[i] || 0)) return (kb[i] || 0) - (ka[i] || 0);
    return 0;
  });
  for (const v of versions) {
    if (want && v !== want) continue;
    const entry = indexJson[v][target];
    if (entry && entry.tarball) return { version: v, url: entry.tarball, sha256: entry.shasum || null };
  }
  throw new Error(`未找到 Zig ${want || 'latest'} (${target}) 的官方包`);
}

// ---- Java (Temurin) ----
function pickTemurin(assetsJson) {
  for (const a of assetsJson) {
    const b = a.binary || {}, pkg = b.package || {};
    if (b.image_type === 'jdk' && pkg.link) {
      return { version: a.release_name || (a.version && a.version.semver) || 'unknown', url: pkg.link, sha256: pkg.checksum || null };
    }
  }
  throw new Error('Adoptium API 未返回可用的 JDK 包');
}

// ---- GCC (WinLibs, Windows) ----
function pickWinlibsAsset(releaseJson, arch) {
  if (arch !== 'x64') throw new Error('Windows 上的 GCC(WinLibs) 仅支持 x64；arm64 请安装 clang');
  const cands = (releaseJson.assets || []).filter((a) => {
    const n = a.name || '';
    return n.endsWith('.zip') && n.includes('x86_64-posix-seh') && n.includes('ucrt');
  });
  if (!cands.length) throw new Error('WinLibs 最新 release 中未找到匹配的 MinGW-w64 包');
  cands.sort((a, b) => (Number(a.name.includes('llvm')) - Number(b.name.includes('llvm'))) || ((a.size || 0) - (b.size || 0)));
  const a = cands[0];
  const m = a.name.match(/gcc-(\d+\.\d+\.\d+)/);
  return { version: m ? m[1] : (releaseJson.tag_name || 'unknown'), url: a.browser_download_url, sha256: null, filename: a.name };
}

// ---- Clang (LLVM, Windows) ----
function pickLlvmAsset(releaseJson, arch) {
  const suffix = arch === 'x64' ? 'win64.exe' : 'win-arm64.exe';
  for (const a of releaseJson.assets || []) {
    const n = a.name || '';
    if (n.startsWith('LLVM-') && n.endsWith(suffix)) {
      const m = n.match(/LLVM-(\d+\.\d+\.\d+)/);
      return { version: m ? m[1] : 'unknown', url: a.browser_download_url, sha256: null, filename: n };
    }
  }
  if (arch === 'arm64') return pickLlvmAsset(releaseJson, 'x64');
  throw new Error('LLVM 最新 release 中未找到 Windows 安装包');
}

// ---- Python (Windows) ----
function pythonLatest(eolJson) {
  for (const cycle of eolJson) {
    if (cycle.latest && !cycle.eol) return cycle.latest;
  }
  throw new Error('无法解析 Python 最新版本');
}
function pythonSpec(version, arch) {
  const suffix = arch === 'x64' ? 'amd64.exe' : 'arm64.exe';
  const filename = `python-${version}-${suffix}`;
  return { version, url: `https://www.python.org/ftp/python/${version}/${filename}`, sha256: null, filename };
}

// ---- Rust ----
function rustupSpec(osName, arch) {
  const triples = {
    'windows/x64': 'x86_64-pc-windows-msvc', 'windows/arm64': 'aarch64-pc-windows-msvc',
    'macos/x64': 'x86_64-apple-darwin', 'macos/arm64': 'aarch64-apple-darwin',
    'linux/x64': 'x86_64-unknown-linux-gnu', 'linux/arm64': 'aarch64-unknown-linux-gnu',
  };
  const triple = triples[`${osName}/${arch}`];
  const exe = osName === 'windows' ? 'rustup-init.exe' : 'rustup-init';
  return { version: 'stable', url: `https://static.rust-lang.org/rustup/dist/${triple}/${exe}`, sha256: null, filename: exe };
}

// 联网解析具体下载规格。
async function resolveSpec(name, osName, arch, want) {
  switch (name) {
    case 'go': return pickGoFile(await httpJson('https://go.dev/dl/?mode=json'), osName, arch, want);
    case 'node': {
      const ver = pickNodeVersion(await httpJson('https://nodejs.org/dist/index.json'), want);
      const spec = nodeSpec(ver, osName, arch);
      try { spec.sha256 = parseShasums((await httpGet(spec.shaUrl)).toString('utf8'), spec.filename); }
      catch { spec.sha256 = null; }
      return spec;
    }
    case 'zig': return pickZig(await httpJson('https://ziglang.org/download/index.json'), osName, arch, want);
    case 'java': {
      const a = archMap(arch, { x64: 'x64', arm64: 'aarch64' });
      const o = { windows: 'windows', macos: 'mac', linux: 'linux' }[osName];
      return pickTemurin(await httpJson(`https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=${a}&image_type=jdk&os=${o}&vendor=eclipse`));
    }
    case 'gcc': return pickWinlibsAsset(await httpJson('https://api.github.com/repos/brechtsanders/winlibs_mingw/releases/latest'), arch);
    case 'clang': return pickLlvmAsset(await httpJson('https://api.github.com/repos/llvm/llvm-project/releases/latest'), arch);
    case 'python': {
      const ver = want || pythonLatest(await httpJson('https://endoflife.date/api/python.json'));
      return pythonSpec(ver, arch);
    }
    case 'rust': return rustupSpec(osName, arch);
    default: throw new Error(`${name} 在 ${osName} 上无需解析下载规格`);
  }
}

module.exports = {
  TOOLCHAINS, resolveSpec,
  pickGoFile, pickNodeVersion, nodeSpec, parseShasums, pickZig, pickTemurin,
  pickWinlibsAsset, pickLlvmAsset, pythonLatest, pythonSpec, rustupSpec, verKey,
};