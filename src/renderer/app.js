'use strict';
// 渲染层逻辑（极简风格）。优先使用 Electron 预加载桥 window.langup；
// 若不存在（纯浏览器预览），退化为演示数据，便于查看界面。
(function () {
  const $ = (id) => document.getElementById(id);
  const grid = $('grid'), logEl = $('log');
  const rows = new Map();
  let busyCount = 0;

  function makeMock() {
    const demo = [
      { name: 'gcc', desc: 'C/C++ 编译器 · GNU', kind: 'archive', installed: false, version: null },
      { name: 'clang', desc: 'C/C++ 编译器 · LLVM/Clang', kind: 'installer', installed: false, version: null },
      { name: 'rust', desc: 'Rust · rustup + stable', kind: 'rustup', installed: true, version: 'stable' },
      { name: 'go', desc: 'Go 语言工具链', kind: 'archive', installed: true, version: '1.23.4' },
      { name: 'node', desc: 'Node.js · 含 npm', kind: 'archive', installed: false, version: null },
      { name: 'zig', desc: 'Zig 编译器', kind: 'archive', installed: false, version: null },
      { name: 'java', desc: 'Java · Temurin JDK 21', kind: 'archive', installed: false, version: null },
      { name: 'python', desc: 'Python 解释器', kind: 'installer', installed: false, version: null },
    ];
    const listeners = [];
    const fire = (p) => listeners.forEach((f) => f(p));
    return {
      __mock: true,
      getState: async () => ({ platform: 'Windows · x64（预览）', root: 'C:\\Users\\you\\.langup', items: demo, appVersion: '1.0.0' }),
      install: async (name) => {
        const it = demo.find((d) => d.name === name);
        for (let p = 0; p <= 100; p += 8) { fire({ name, event: 'progress', data: { percent: p, done: p * 1e6, total: 1.25e8 } }); await new Promise((r) => setTimeout(r, 55)); }
        for (const [ph, label] of [['extract', '解压'], ['env', '配置 PATH'], ['done', '完成']]) { fire({ name, event: 'phase', data: { phase: ph, label } }); await new Promise((r) => setTimeout(r, 160)); }
        it.installed = true; it.version = 'latest';
        return { ok: true };
      },
      uninstall: async (name) => { const it = demo.find((d) => d.name === name); it.installed = false; it.version = null; return { ok: true }; },
      doctor: async () => ({ results: demo.filter((d) => d.installed).map((d) => ({ name: d.name, version: d.version, ok: true, probe: d.name + ' (演示)', missing: [] })) }),
      envScript: async () => '$env:Path = "C:\\Users\\you\\.langup\\toolchains\\go\\bin;" + $env:Path',
      openRoot: async () => true,
      confirm: async () => true,
      onEvent: (cb) => { listeners.push(cb); return () => {}; },
    };
  }
  const api = window.langup || makeMock();

  // 主题：默认跟随系统（自动），可手动切浅色/深色，偏好持久化。
  const THEME_KEY = 'langup-theme';
  const THEME_ORDER = ['auto', 'light', 'dark'];
  const THEME_LABEL = { auto: '自动', light: '浅色', dark: '深色' };
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  const storedTheme = () => { try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch (e) { return 'auto'; } };
  function applyTheme() {
    const t = storedTheme();
    const dark = t === 'dark' || (t === 'auto' && mql.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('btnTheme').textContent = THEME_LABEL[t] || THEME_LABEL.auto;
  }
  $('btnTheme').onclick = () => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(storedTheme()) + 1) % THEME_ORDER.length];
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* 忽略存储失败 */ }
    applyTheme();
  };
  if (mql.addEventListener) mql.addEventListener('change', () => { if (storedTheme() === 'auto') applyTheme(); });
  applyTheme();

  function log(msg, cls) {
    const line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = msg;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
    while (logEl.childElementCount > 500) logEl.removeChild(logEl.firstChild);
  }
  function setBusy(on) {
    busyCount = Math.max(0, busyCount + (on ? 1 : -1));
    $('busyDot').classList.toggle('on', busyCount > 0);
  }

  // 一行一个工具链：名称 + 描述 | 状态 · 版本 · 操作
  function renderRow(item) {
    const el = document.createElement('div');
    el.className = 'row';
    el.innerHTML = `
      <div class="row-main">
        <h3>${item.name}</h3>
        <p>${item.desc}</p>
        <div class="phase"></div>
      </div>
      <div class="row-side">
        <span class="state ${item.installed ? 'on' : ''}">${item.installed ? '已安装' : '未安装'}</span>
        <span class="ver">${item.version || ''}</span>
        <span class="actions"></span>
      </div>
      <div class="progress"><i></i></div>`;
    const actions = el.querySelector('.actions');
    const installBtn = document.createElement('button');
    installBtn.className = item.installed ? 'btn link' : 'btn pill';
    installBtn.textContent = item.installed ? '重装' : '安装';
    installBtn.onclick = () => doInstall(item.name, item.installed);
    actions.appendChild(installBtn);
    if (item.installed) {
      const un = document.createElement('button');
      un.className = 'btn link danger';
      un.textContent = '卸载';
      un.onclick = () => doUninstall(item.name);
      actions.appendChild(un);
    }
    rows.set(item.name, {
      el, item, installBtn,
      bar: el.querySelector('.progress'), fill: el.querySelector('.progress > i'),
      phase: el.querySelector('.phase'), status: el.querySelector('.state'), ver: el.querySelector('.ver'),
    });
    return el;
  }

  async function refresh() {
    const s = await api.getState();
    $('platformChip').textContent = s.platform;
    $('rootPath').textContent = s.root;
    const installed = s.items.filter((i) => i.installed).length;
    $('countInfo').textContent = `已安装 ${installed} / ${s.items.length}`;
    grid.innerHTML = '';
    rows.clear();
    s.items.forEach((it) => grid.appendChild(renderRow(it)));
  }

  function rowBusy(name, on) {
    const c = rows.get(name); if (!c) return;
    c.installBtn.disabled = on;
    c.bar.classList.toggle('show', on);
    if (on) { c.status.className = 'state busy'; c.status.textContent = '处理中'; }
  }
  async function doInstall(name, force) {
    const c = rows.get(name);
    if (c && c.item.kind === 'system') {
      const ok = await api.confirm(`「${name}」将通过系统包管理器安装，可能需要管理员权限。继续？`);
      if (!ok) return;
    }
    rowBusy(name, true); setBusy(true);
    log(`安装 ${name} …`, 'l-cmd');
    const r = await api.install(name, { force });
    setBusy(false);
    if (r.ok) log(`${name} 安装成功`, 'l-ok');
    else {
      log(`${name} 安装失败 · ${r.error}`, 'l-err');
      const cc = rows.get(name);
      if (cc) { cc.status.className = 'state err'; cc.status.textContent = '失败'; cc.bar.classList.remove('show'); cc.installBtn.disabled = false; cc.phase.textContent = ''; }
    }
    await refresh();
  }
  async function doUninstall(name) {
    const ok = await api.confirm(`确定卸载「${name}」？将移除其文件与 PATH 配置。`);
    if (!ok) return;
    rowBusy(name, true); setBusy(true);
    log(`卸载 ${name} …`, 'l-cmd');
    const r = await api.uninstall(name);
    setBusy(false);
    log(r.ok ? `${name} 已卸载` : `${name} 卸载失败 · ${r.error}`, r.ok ? 'l-ok' : 'l-err');
    await refresh();
  }

  api.onEvent(({ name, event, data }) => {
    const c = rows.get(name);
    if (event === 'log') { log(`${name} · ${data}`, data.startsWith('$') ? 'l-cmd' : (data.startsWith('错误') ? 'l-err' : '')); return; }
    if (!c) return;
    if (event === 'progress') {
      c.bar.classList.add('show');
      c.fill.style.width = (data.percent || 0) + '%';
      const mb = (d) => (d / 1e6).toFixed(1);
      c.phase.textContent = data.total ? `下载 ${data.percent}% · ${mb(data.done)} / ${mb(data.total)} MB` : `下载 ${mb(data.done)} MB`;
    } else if (event === 'phase') {
      c.phase.textContent = data.label || data.phase;
      if (data.phase === 'done') c.fill.style.width = '100%';
      if (data.phase === 'error') { c.status.className = 'state err'; c.status.textContent = '失败'; }
    }
  });

  function openModal(title, node) {
    $('modalTitle').textContent = title;
    const body = $('modalBody'); body.innerHTML = ''; body.appendChild(node);
    $('modalMask').hidden = false;
  }
  function closeModal() { $('modalMask').hidden = true; }
  $('modalClose').onclick = closeModal;
  $('modalMask').addEventListener('click', (e) => { if (e.target === $('modalMask')) closeModal(); });

  $('btnDoctor').onclick = async () => {
    const r = await api.doctor();
    const wrap = document.createElement('div');
    if (!r.results.length) wrap.innerHTML = '<div class="empty">尚未安装任何工具链。先安装一个试试。</div>';
    r.results.forEach((x) => {
      const row = document.createElement('div'); row.className = 'doc-row';
      row.innerHTML = `<span class="mark ${x.ok ? 'ok' : 'bad'}">${x.ok ? '✓' : '✗'}</span>
        <span class="dname">${x.name}</span>
        <span class="dver">${x.probe || (x.missing && x.missing.length ? '目录缺失' : x.version || '')}</span>`;
      wrap.appendChild(row);
    });
    openModal('环境体检', wrap);
  };

  $('btnEnv').onclick = async () => {
    const script = await api.envScript();
    const wrap = document.createElement('div');
    const tip = document.createElement('p'); tip.className = 'muted';
    tip.textContent = '在当前终端执行以下命令可临时生效；安装时已写入持久化配置，重启终端即可。';
    const pre = document.createElement('pre'); pre.textContent = script;
    const copy = document.createElement('button'); copy.className = 'btn pill'; copy.textContent = '复制';
    copy.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(script); copy.textContent = '已复制'; };
    wrap.append(tip, pre, copy);
    openModal('PATH 配置', wrap);
  };

  $('btnOpenRoot').onclick = () => api.openRoot();
  $('btnClearLog').onclick = () => { logEl.innerHTML = ''; };
  $('btnInstallAll').onclick = async () => {
    const s = await api.getState();
    const todo = s.items.filter((i) => !i.installed).map((i) => i.name);
    if (!todo.length) { log('所有工具链均已安装', 'l-ok'); return; }
    const ok = await api.confirm(`将依次安装：${todo.join('、')}。继续？`);
    if (!ok) return;
    for (const n of todo) await doInstall(n, false);
  };

  refresh();
  log('LangUp 就绪。点击「安装」，或右上角「全部安装」。', 'l-ok');
  if (api.__mock) log('浏览器预览模式（演示数据），实际功能请在 Electron 应用中运行。', 'l-cmd');
})();