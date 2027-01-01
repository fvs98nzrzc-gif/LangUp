'use strict';
// 网络下载：重试、流式进度回调、SHA256 校验、原子落盘。仅用 Node 内置能力。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UA = 'langup/1.0.0 (+https://github.com/langup/langup)';
const RETRIES = 3;
const TIMEOUT = 60000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function httpGet(url, { timeout = TIMEOUT, retries = RETRIES } = {}) {
  let last;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(timeout),
        redirect: 'follow',
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      last = e;
      if (attempt < retries) await sleep(1000 * 2 ** attempt);
    }
  }
  throw new Error(`请求失败: ${url} (${last && last.message})`);
}

async function httpJson(url, opts) {
  return JSON.parse((await httpGet(url, opts)).toString('utf8'));
}

// 流式下载到 dest，onProgress({done,total,percent}) 回调；可选 sha256 校验。
// 超时采用“无数据活动”计时：只要持续有数据流入就不会中断，适合大文件。
async function downloadFile(url, dest, { sha256 = null, onProgress = null, timeout = TIMEOUT } = {}) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  let last;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    const controller = new AbortController();
    let timer = setTimeout(() => controller.abort(), timeout);
    const touch = () => { clearTimeout(timer); timer = setTimeout(() => controller.abort(), timeout); };
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: controller.signal,
        redirect: 'follow',
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const total = Number(res.headers.get('content-length') || 0);
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(tmp);
      let done = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done: fin, value } = await reader.read();
        if (fin) break;
        touch();
        const buf = Buffer.from(value);
        hash.update(buf);
        done += buf.length;
        if (!out.write(buf)) await new Promise((r) => out.once('drain', r));
        if (onProgress) onProgress({ done, total, percent: total ? Math.floor((done * 100) / total) : 0 });
      }
      await new Promise((r) => out.end(r));
      if (sha256 && hash.digest('hex').toLowerCase() !== String(sha256).toLowerCase()) {
        fs.rmSync(tmp, { force: true });
        throw new Error('SHA256 校验失败');
      }
      fs.renameSync(tmp, dest);
      return dest;
    } catch (e) {
      last = e;
      fs.rmSync(tmp, { force: true });
      if (attempt < RETRIES) await sleep(1000 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`下载失败: ${url} (${last && last.message})`);
}

module.exports = { httpGet, httpJson, downloadFile, UA };