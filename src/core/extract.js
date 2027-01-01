'use strict';
// 解压：zip 用 adm-zip（纯 JS，跨平台）；tar.gz/tgz/tar.xz/tar.bz2 用系统 tar。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const AdmZip = require('adm-zip');

function extractArchive(archive, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const name = archive.toLowerCase();
  if (name.endsWith('.zip')) {
    new AdmZip(archive).extractAllTo(dest, true);
  } else if (/\.(tar\.gz|tgz|tar\.xz|tar\.bz2|tar)$/.test(name)) {
    execFileSync('tar', ['-xf', archive, '-C', dest], { stdio: 'ignore' });
  } else {
    throw new Error('无法识别的压缩格式: ' + path.basename(archive));
  }
}

// 若解压结果只有一个顶层目录，则进入该目录（多数官方包如此）。
function effectiveRoot(dest) {
  const entries = fs.readdirSync(dest);
  if (entries.length === 1) {
    const p = path.join(dest, entries[0]);
    if (fs.statSync(p).isDirectory()) return p;
  }
  return dest;
}

module.exports = { extractArchive, effectiveRoot };