'use strict';
// PATH / 环境变量配置：Windows 写用户级 PATH 并广播；Unix 写 env 脚本 + shell rc 托管块。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const SEP = process.platform === 'win32' ? ';' : ':';
const norm = (p) => {
  let n = path.normalize(p);
  if (process.platform === 'win32') n = n.toLowerCase();
  return n.replace(/[\\/]+$/, '');
};

// 合并 PATH：additions 优先，去重保序。
function mergePath(existing, additions, sep = SEP) {
  const seen = new Set(); const out = [];
  for (const p of [...additions, ...String(existing || '').split(sep).filter(Boolean)]) {
    const k = norm(p);
    if (!seen.has(k)) { seen.add(k); out.push(p); }
  }
  return out.join(sep);
}

const RC_BEGIN = '# >>> langup >>>';
const RC_END = '# <<< langup <<<';

// 幂等写入托管块。
function upsertBlock(text, block) {
  const body = `${RC_BEGIN}\n${block}\n${RC_END}`;
  const re = new RegExp(RC_BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?' + RC_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (re.test(text)) return text.replace(re, () => body);
  const sep = !text || text.endsWith('\n') ? '' : '\n';
  return text + sep + body + '\n';
}

function unixRcTargets(home) {
  const targets = [path.join(home, '.profile')];
  for (const n of ['.bashrc', '.bash_profile', '.zshrc']) {
    const p = path.join(home, n);
    if (fs.existsSync(p)) targets.push(p);
  }
  const fish = path.join(home, '.config', 'fish', 'config.fish');
  if (fs.existsSync(fish)) targets.push(fish);
  return targets;
}

// ---- Windows：通过 PowerShell .NET 读写用户 PATH（可处理超长 PATH），并广播变更 ----
function ps(script, extraEnv = {}) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8', env: { ...process.env, ...extraEnv } });
  if (r.status !== 0) throw new Error('PowerShell 失败: ' + (r.stderr || r.stdout || '').trim());
  return (r.stdout || '').replace(/\r?\n$/, '');
}
function windowsGetUserPath() {
  return ps("[Environment]::GetEnvironmentVariable('Path','User')");
}
function windowsSetUserPath(value) {
  const script = [
    "$v=$env:LANGUP_NEWPATH",
    "[Environment]::SetEnvironmentVariable('Path',$v,'User')",
    "if (-not ('Win32.NativeMethods' -as [type])) {",
    "  Add-Type -Namespace Win32 -Name NativeMethods -MemberDefinition '[DllImport(\"user32.dll\",SetLastError=true,CharSet=CharSet.Auto)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd,uint Msg,UIntPtr wParam,string lParam,uint fuFlags,uint uTimeout,out UIntPtr lpdwResult);'",
    "}",
    "$r=[UIntPtr]::Zero",
    "[Win32.NativeMethods]::SendMessageTimeout([IntPtr]0xffff,0x1A,[UIntPtr]::Zero,'Environment',2,5000,[ref]$r) | Out-Null",
  ].join('\n');
  ps(script, { LANGUP_NEWPATH: value });
}

// 依据状态重建 PATH 配置。
function syncEnv(root, state, home) {
  home = home || os.homedir();
  const bins = [];
  for (const tc of Object.values(state.toolchains)) bins.push(...(tc.binDirs || []));

  if (process.platform === 'win32') {
    const cur = windowsGetUserPath();
    const prefix = norm(root);
    const binSet = new Set(bins.map(norm));
    const kept = cur.split(';').filter((p) => p && !(norm(p).startsWith(prefix) && !binSet.has(norm(p))));
    const next = mergePath(kept.join(';'), bins, ';');
    if (next !== cur) windowsSetUserPath(next);
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'env.ps1'), '$env:Path = "' + bins.join(';') + ';" + $env:Path\n', 'utf8');
    fs.writeFileSync(path.join(root, 'env.cmd'), '@echo off\r\nset "PATH=' + bins.join(';') + ';%PATH%"\r\n', 'utf8');
  } else {
    fs.mkdirSync(root, { recursive: true });
    const sh = bins.length ? 'export PATH="' + bins.join(':') + ':$PATH"\n' : '';
    fs.writeFileSync(path.join(root, 'env.sh'), sh, 'utf8');
    fs.writeFileSync(path.join(root, 'env.fish'), bins.map((b) => `fish_add_path -g ${b}`).join('\n') + '\n', 'utf8');
    const block = `[ -f "${root}/env.sh" ] && . "${root}/env.sh"`;
    const fishBlock = `if test -f "${root}/env.fish"; source "${root}/env.fish"; end`;
    for (const rc of unixRcTargets(home)) {
      const isFish = path.basename(rc) === 'config.fish';
      const text = fs.existsSync(rc) ? fs.readFileSync(rc, 'utf8') : '';
      const next = upsertBlock(text, isFish ? fishBlock : block);
      if (next !== text) {
        fs.mkdirSync(path.dirname(rc), { recursive: true });
        fs.writeFileSync(rc, next, 'utf8');
      }
    }
  }
}

// 生成当前 shell 的临时加载脚本（供 GUI 展示 / eval）。
function envScript(state, shell) {
  const bins = [];
  for (const tc of Object.values(state.toolchains)) bins.push(...(tc.binDirs || []));
  if (!bins.length) return '# langup: 无已安装工具链';
  if (['bash', 'zsh', 'sh', 'ksh'].includes(shell)) return 'export PATH="' + bins.join(':') + ':$PATH"';
  if (shell === 'fish') return bins.map((b) => `fish_add_path -g ${b}`).join('\n');
  if (shell === 'powershell') return '$env:Path = "' + bins.join(';') + ';" + $env:Path';
  if (shell === 'cmd') return 'set "PATH=' + bins.join(';') + ';%PATH%"';
  return '# langup: 未知 shell ' + shell;
}

module.exports = { mergePath, upsertBlock, syncEnv, envScript, unixRcTargets, windowsGetUserPath, windowsSetUserPath, RC_BEGIN, RC_END };