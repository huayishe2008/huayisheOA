/* ============ 核心：状态 / 接口 / 外壳 / 登录 / 弹窗 ============ */
(function () {
  const S = {
    token: localStorage.getItem('oa_token') || '',
    boot: null,
    view: 'dashboard',
    searchTimer: null,
    helpKey: '',
  };
  window.OA = { S, views: {} };

  /* ---------- 工具 ---------- */
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const TODAY = () => dstr(new Date());
  const md = (s) => (s ? s.slice(5).replace('-', '/') : '');
  const STATUS = {
    todo: { t: '未开始', c: 'tag-todo' },
    doing: { t: '进行中', c: 'tag-doing' },
    paused: { t: '已暂停', c: 'tag-review' },
    done: { t: '已完成', c: 'tag-done' },
  };
  const LV = {
    normal: { t: '普通', c: 'lv-normal' },
    L3: { t: '三级响应', c: 'lv-L3' },
    L2: { t: '二级响应', c: 'lv-L2' },
    L1: { t: '一级响应', c: 'lv-L1' },
  };
  const LEVEL_NAME = { 1: '一级·管理员', 2: '二级·管理', 3: '三级·执行' };
  const ACT = {
    create: '新增', update: '修改', delete: '删除', login: '登录', login_failed: '登录失败',
    password_change: '修改密码', register: '注册申请', approve: '审批通过', reject: '驳回',
    resubmit: '重新提交', urge: '催办', upload: '上传', download: '下载', export: '导出',
    backup: '备份', ai: 'AI 解析', deny: '越权拦截', password_reset: '重置密码',
  };

  function fmtDate(s) { return s ? s.slice(0, 10) : ''; }
  function fmtTime(s) { return s ? s.replace('T', ' ').slice(0, 16) : ''; }
  // 按自然日做整日差：今天到期 = 0，昨天到期 = -1
  function dayNum(s) {
    if (!s) return NaN;
    const p = String(s).slice(0, 10).split('-').map(Number);
    return Date.UTC(p[0], (p[1] || 1) - 1, p[2] || 1) / 86400000;
  }
  function todayStr() {
    const d = new Date(Date.now() + 8 * 3600000);
    return d.toISOString().slice(0, 10);
  }
  function daysLeft(due) { return Math.round(dayNum(due) - dayNum(todayStr())); }
  function initials(name) { return (name || '?').slice(0, 2); }
  function avatar(u, size) {
    const st = size ? `width:${size}px;height:${size}px;font-size:${Math.round(size * .42)}px;` : '';
    return `<span class="avatar" style="${st}background:${h((u && u.avatar) || '#004098')}">${h(initials(u && u.name))}</span>`;
  }
  function cores() { return (S.boot && S.boot.org) || { centers: [], depts: [], groups: [] }; }
  function deptName(id) { const d = cores().depts.find((x) => x.id === id); return d ? d.name : ''; }
  function centerName(id) { const c = cores().centers.find((x) => x.id === id); return c ? c.name : ''; }
  function user(id) { return (S.boot.users || []).find((x) => x.id === id) || { id, name: '未知' }; }
  function userName(id) { return user(id).name; }
  function project(id) { return (S.boot.projects || []).find((x) => x.id === id); }
  function isL1() { return S.boot && S.boot.me.level === 1; }
  function isL2() { return S.boot && S.boot.me.level === 2; }
  function myDept() { return S.boot ? S.boot.me.deptId : null; }

  /* ---------- 二级部门选择器（先中心，后部门） ---------- */
  function deptPair(prefix, opts) {
    const o = opts || {};
    const org = cores();
    const centers = o.centers || org.centers || [];
    const depts = o.depts || org.depts || [];
    const allowOffice = o.allowOffice !== false && depts.some((d) => d.id === 'D0');
    const dis = o.disabled ? ' disabled' : '';
    const deptId = o.deptId || '';
    let centerId = o.centerId || '';
    if (!centerId && deptId) {
      const dd = depts.find((d) => d.id === deptId);
      centerId = (dd && dd.centerId) || (deptId === 'D0' ? 'DIRECT' : '');
    }
    if (centerId === 'DIRECT' && !allowOffice) centerId = '';
    if (!centerId && centers.length) centerId = centers[0].id;
    if (centerId !== 'DIRECT' && !centers.some((c) => c.id === centerId)) centerId = centers.length ? centers[0].id : (allowOffice ? 'DIRECT' : '');
    const centerOpts = centers.map((c) => `<option value="${h(c.id)}"${centerId === c.id ? ' selected' : ''}>${h(c.name)}</option>`).join('')
      + (allowOffice ? `<option value="DIRECT"${centerId === 'DIRECT' ? ' selected' : ''}>办公室（直属）</option>` : '');
    const subs = depts.filter((d) => (centerId === 'DIRECT' ? d.id === 'D0' : d.centerId === centerId));
    const emptyOpt = o.allowEmptyDept && centerId !== 'DIRECT' ? `<option value=""${deptId ? '' : ' selected'}>中心层级（不指定部门）</option>` : '';
    const deptOpts = emptyOpt + (subs.map((d) => `<option value="${h(d.id)}"${deptId === d.id ? ' selected' : ''}>${h(d.name)}</option>`).join('')
      || '<option value="">暂无部门</option>');
    return `<div class="field"><label>${h(o.centerLabel || '所属中心')}</label><select class="select" id="${prefix}C"${dis}>${centerOpts}</select></div>
      <div class="field"><label>${h(o.deptLabel || '所属部门')}</label><select class="select" id="${prefix}D"${dis}>${deptOpts}</select></div>`;
  }

  function bindDeptPair(prefix, opts) {
    const o = opts || {};
    const c = document.getElementById(prefix + 'C');
    const d = document.getElementById(prefix + 'D');
    if (!c || !d) return null;
    const depts = o.depts || cores().depts || [];
    const refill = (keep) => {
      const list = c.value === 'DIRECT' ? depts.filter((x) => x.id === 'D0') : depts.filter((x) => x.centerId === c.value);
      const empty = o.allowEmptyDept && c.value !== 'DIRECT' ? `<option value=""${keep ? '' : ' selected'}>中心层级（不指定部门）</option>` : '';
      d.innerHTML = empty + (list.map((x) => `<option value="${h(x.id)}"${keep === x.id ? ' selected' : ''}>${h(x.name)}</option>`).join('') || '<option value="">暂无部门</option>');
    };
    c.addEventListener('change', () => refill(''));
    refill(d.value);
    return {
      center: () => c.value,
      dept: () => d.value,
      setDept(id) {
        const dd = depts.find((x) => x.id === id);
        if (!dd) return;
        if (dd.centerId) c.value = dd.centerId; else if (dd.id === 'D0' && c.querySelector('option[value="DIRECT"]')) c.value = 'DIRECT';
        refill(id);
      },
    };
  }

  function deptFilterOptions(selected) {
    const org = cores();
    const one = (d) => `<option value="${h(d.id)}"${selected === d.id ? ' selected' : ''}>${h(d.name)}</option>`;
    const office = org.depts.filter((d) => !d.centerId);
    return `<option value="">全部部门</option>`
      + org.centers.map((c) => `<optgroup label="${h(c.name)}">${org.depts.filter((d) => d.centerId === c.id).map(one).join('')}</optgroup>`).join('')
      + (office.length ? `<optgroup label="办公室（直属）">${office.map(one).join('')}</optgroup>` : '');
  }

  function toast(msg, kind) {
    const w = document.getElementById('toastWrap');
    const d = document.createElement('div');
    d.className = 'toast ' + (kind || '');
    d.textContent = msg;
    w.appendChild(d);
    setTimeout(() => { d.style.opacity = '0'; d.style.transform = 'translateY(6px)'; d.style.transition = '.2s'; }, 2200);
    setTimeout(() => d.remove(), 2600);
  }

  async function api(method, path, body) {
    const opt = { method, headers: {} };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    if (S.token) opt.headers.Authorization = 'Bearer ' + S.token;
    const res = await fetch(path, opt);
    if (path.endsWith('.csv') || path.includes('download')) return res;
    let j = null;
    const txt = await res.text();
    try { j = JSON.parse(txt); } catch { throw new Error('服务返回格式异常'); }
    if (res.status === 401) { logout(true); throw new Error('登录已过期，请重新登录'); }
    if (!j.ok) { const e = new Error(j.error || '操作失败'); e.fields = j.fields; throw e; }
    return j.data;
  }
  async function boot() {
    S.boot = await api('GET', '/api/bootstrap');
    return S.boot;
  }
  async function reload(view) {
    await boot();
    render(view || S.view);
  }

  /* ---------- 弹窗 ---------- */
  function modal({ title, body, wide, footer, closable = true, onMount }) {
    closeModal();
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal${wide ? ' wide' : ''}">
      <div class="modal-head"><b style="font-size:14px">${h(title)}</b>${closable ? '<button class="btn btn-ghost btn-sm" data-close style="margin-left:auto">关闭</button>' : '<span style="margin-left:auto;font-size:11.5px;color:var(--faint)">必填步骤</span>'}</div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div>`;
    document.getElementById('modalRoot').appendChild(mask);
    mask.addEventListener('click', (e) => {
      if (e.target === mask && closable) closeModal();
      if (e.target.closest('[data-close]')) closeModal();
    });
    if (onMount) onMount(mask);
    return mask;
  }
  function closeModal() { document.getElementById('modalRoot').innerHTML = ''; }

  /* ---------- 退出 ---------- */
  function logout(silent) {
    localStorage.removeItem('oa_token');
    S.token = '';
    S.boot = null;
    if (!silent) location.reload();
  }

  /* ---------- 侧边导航 ---------- */
  const NAV = [
    { v: 'dashboard', t: '工作台', i: 'grid', roles: [1, 2, 3], visitor: true },
    { v: 'progress', t: '工作进度表', i: 'table', roles: [1, 2, 3], visitor: true },
    { v: 'projects', t: '工作推进', i: 'chart', roles: [1, 2, 3], visitor: true },
    { v: 'contacts', t: '会议与对接', i: 'link', roles: [1, 2, 3] },
    { v: 'approvals', t: '表单与审批', i: 'check', roles: [1, 2, 3], badge: 'todoApprovals' },
    { v: 'forms', t: '收集表', i: 'clipboard', roles: [1, 2, 3] },
    { v: 'notices', t: '通知公告', i: 'bell', roles: [1, 2, 3], badge: 'unreadNotices', visitor: true },
    { v: 'files', t: '资料库', i: 'folder', roles: [1, 2, 3] },
    { v: 'members', t: '成员与组织', i: 'users', roles: [1, 2, 3] },
    { v: 'logs', t: '修改日志', i: 'clock', roles: [1, 2, 3], badge: 'unreadLogs', topOnly: true },
    { v: 'admin', t: '管理后台', i: 'shield', roles: [1, 2, 3], topOnly: true },
  ];
  const ICONS = {
    grid: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
    table: '<path d="M4 5h16v14H4zM4 10h16M9 5v14"/>',
    chart: '<path d="M4 20V4M4 20h16M8 16V10M13 16V7M18 16v-4"/>',
    link: '<path d="M10 13a4 4 0 006 .6l2-2a4 4 0 00-6-6l-1 1M14 11a4 4 0 00-6-.6l-2 2a4 4 0 006 6l1-1"/>',
    clipboard: '<path d="M9 4h6v3H9z"/><path d="M8 5H5v15h14V5h-3"/><path d="M9 11h6M9 15h4"/>',
    check: '<path d="M9 13l2 2 4-4"/><path d="M12 3l8 4v5c0 5-4 8-8 10-4-2-8-5-8-10V7z"/>',
    bell: '<path d="M6 16V10a6 6 0 0112 0v6l1 2H5zM10 20a2 2 0 004 0"/>',
    folder: '<path d="M3 7h7l2 2h9v10H3z"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6M17 5a3 3 0 010 6M18 20c0-3-1-5-3-6"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v5l3 2"/>',
    shield: '<path d="M12 3l8 4v5c0 5-4 8-8 10-4-2-8-5-8-10V7z"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 014.7 1c0 1.5-2.2 1.8-2.2 3.2M12 17h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
  };
  const icon = (n) => `<svg class="nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">${ICONS[n] || ''}</svg>`;

  function badgeValue(key) {
    const b = S.boot;
    if (!b) return 0;
    if (key === 'todoApprovals') return (b.todoApprovals || []).length;
    if (key === 'unreadNotices') return (b.notifications || []).filter((m) => !m.read).length;
    if (key === 'unreadLogs') return b.unreadLogs || 0;
    return 0;
  }

  function renderSidebar() {
    const b = S.boot;
    const role = b.me.level;
    const isVisitor = !!b.me.isVisitor;
    const isTop = !!b.me.isTop;
    const items = NAV.filter((n) => (isVisitor ? !!n.visitor : n.roles.includes(role)))
      .filter((n) => (isVisitor ? true : (!n.topOnly || isTop)));
    document.getElementById('sidebar').innerHTML = `
      <div class="brand" title="黄冈师范学院传媒与影视学院话艺社 OA v3.1">
        <div class="brand-mark">话</div>
        <div><div class="brand-name">话艺社 OA</div><div class="brand-sub">${h(b.scope)} · ${h(isVisitor ? '访客只读' : LEVEL_NAME[role])}</div></div>
      </div>
      <div class="nav-label">${isVisitor ? '公开区' : '工作区'}</div>
      ${items.map((n) => {
        const c = n.badge ? badgeValue(n.badge) : 0;
        return `<div class="nav-item${S.view === n.v ? ' active' : ''}" data-view="${n.v}">${icon(n.i)}<span>${n.t}</span>${c ? `<span class="nav-badge">${c > 99 ? '99+' : c}</span>` : ''}</div>`;
      }).join('')}
      <div class="nav-label">帮助</div>
      <div class="nav-item" data-act="help">${icon('help')}<span>使用说明</span></div>
      <div class="sidebar-foot" data-act="me">
        ${avatar(b.me, 30)}
        <div style="min-width:0;flex:1">
          <div style="font-size:12.5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(b.me.name)}</div>
          <div style="font-size:11px;color:#8FA7C4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${h(b.me.title || '')}</div>
        </div>
      </div>`;
    document.getElementById('sidebar').querySelectorAll('[data-view]').forEach((el) => {
      el.addEventListener('click', () => { closeDrawer(); render(el.dataset.view); });
    });
    document.querySelectorAll('#sidebar [data-act="help"]').forEach((el) => el.addEventListener('click', () => { closeDrawer(); showHelp(); }));
    document.querySelectorAll('#sidebar [data-act="me"]').forEach((el) => el.addEventListener('click', () => { closeDrawer(); userMenu(); }));
  }

  function renderTopbar() {
    const b = S.boot;
    const cur = NAV.find((n) => n.v === S.view) || { t: '工作台' };
    const unread = (b.notifications || []).filter((m) => !m.read).length;
    document.getElementById('topbar').innerHTML = `
      <button class="btn btn-ghost btn-sm only-mobile" data-act="drawer" style="margin-right:2px">☰</button>
      <h1>${cur.t}</h1><span class="sub">${h(TODAY())}　${h(b.scope)}</span>
      <div class="topbar-right">
        <div class="search">
          ${icon('search')}
          <input class="input" id="gSearch" placeholder="搜索任务 / 文件 / 通知" autocomplete="off" />
          <div id="searchPanel"></div>
        </div>
        <button class="btn btn-ghost btn-sm" data-act="notices" title="通知">🔔${unread ? `<span class="nav-badge" style="margin-left:4px">${unread}</span>` : ''}</button>
        <button class="btn btn-ghost btn-sm" data-act="help" title="使用说明">?</button>
        <span data-act="me" style="cursor:pointer">${avatar(b.me, 28)}</span>
      </div>`;
    document.querySelectorAll('#topbar [data-act="notices"]').forEach((el) => el.addEventListener('click', () => render('notices')));
    document.querySelectorAll('#topbar [data-act="help"]').forEach((el) => el.addEventListener('click', () => showHelp()));
    document.querySelectorAll('#topbar [data-act="me"]').forEach((el) => el.addEventListener('click', () => userMenu()));
    const dr = document.querySelector('#topbar [data-act="drawer"]');
    if (dr) dr.addEventListener('click', () => {
      const sb = document.getElementById('sidebar');
      sb.classList.add('open');
      const sc = document.createElement('div');
      sc.className = 'scrim'; sc.id = 'scrim';
      sc.addEventListener('click', closeDrawer);
      document.body.appendChild(sc);
    });
    bindSearch();
  }

  function closeDrawer() {
    const sb = document.getElementById('sidebar');
    if (sb) sb.classList.remove('open');
    const sc = document.getElementById('scrim');
    if (sc) sc.remove();
  }

  function userMenu() {
    const b = S.boot;
    modal({
      title: '账号',
      body: `<div style="display:flex;gap:12px;align-items:center;margin-bottom:14px">
        ${avatar(b.me, 44)}
        <div><div style="font-size:15px;font-weight:600">${h(b.me.name)}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:2px">${h(b.me.title)} · ${h(b.scope)} · ${h(LEVEL_NAME[b.me.level])}</div>
        <div style="font-size:11.5px;color:var(--faint);margin-top:2px">账号 ${h(b.me.username)}｜上次登录 ${h(fmtTime(b.me.lastLoginAt))}</div></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button class="btn" data-a="pw">修改登录密码</button>
        <button class="btn" data-a="help">查看使用说明</button>
        <button class="btn btn-danger" data-a="out">退出登录</button>
      </div>`,
      onMount(m) {
        m.querySelector('[data-a="pw"]').addEventListener('click', () => { closeModal(); passwordModal(false); });
        m.querySelector('[data-a="help"]').addEventListener('click', () => { closeModal(); showHelp(); });
        m.querySelector('[data-a="out"]').addEventListener('click', () => logout());
      },
    });
  }

  /* ---------- 全局搜索 ---------- */
  function bindSearch() {
    const inp = document.getElementById('gSearch');
    const panel = document.getElementById('searchPanel');
    if (!inp || !panel) return;
    inp.addEventListener('input', () => {
      clearTimeout(S.searchTimer);
      const q = inp.value.trim();
      if (!q) { panel.innerHTML = ''; return; }
      S.searchTimer = setTimeout(async () => {
        try {
          const r = await api('GET', '/api/search?q=' + encodeURIComponent(q));
          const sec = (t, rows, fn, type) => rows.length ? `<div class="sp-sec">${t}</div>${rows.map((x) => `<div class="sp-row" data-t="${type}" data-id="${h(x.id)}">${h(fn(x))}</div>`).join('')}` : '';
          panel.innerHTML = `<div class="search-panel">${sec('任务', r.tasks, (x) => `${x.title} <span style="color:var(--faint);margin-left:auto">${x.dept}</span>`, 'task')}${sec('文件', r.files, (x) => `${x.name} <span style="color:var(--faint);margin-left:auto">${x.folder}</span>`, 'file')}${sec('通知', r.notices, (x) => x.title, 'notice')}${(!r.tasks.length && !r.files.length && !r.notices.length) ? '<div class="empty">没有匹配结果</div>' : ''}</div>`;
          panel.querySelectorAll('.sp-row').forEach((row) => {
            row.addEventListener('click', () => {
              panel.innerHTML = '';
              inp.value = '';
              if (row.dataset.t === 'task') openTask(row.dataset.id);
              if (row.dataset.t === 'file') render('files');
              if (row.dataset.t === 'notice') render('notices');
            });
          });
        } catch (e) { panel.innerHTML = `<div class="search-panel"><div class="empty">${h(e.message)}</div></div>`; }
      }, 300);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search')) panel.innerHTML = '';
    }, { once: true });
  }

  /* ---------- 主渲染 ---------- */
  function render(view) {
    if (!S.boot) return;
    S.view = view || S.view;
    document.body.classList.toggle('on-dashboard', S.view === 'dashboard');
    renderSidebar();
    renderTopbar();
    const c = document.getElementById('content');
    const fn = OA.views[S.view] || OA.views.dashboard;
    c.scrollTop = 0;
    fn(c);
  }
  OA.render = render;
  OA.reload = reload;
  OA.api = api;
  OA.modal = modal;
  OA.closeModal = closeModal;
  OA.toast = toast;
  OA.h = h;
  OA.util = { STATUS, LV, LEVEL_NAME, ACT, deptName, centerName, userName, user, project, avatar, md, fmtDate, fmtTime, daysLeft, avatar, TODAY, dstr, deptFilterOptions };
  OA.deptPair = deptPair;
  OA.bindDeptPair = bindDeptPair;
  OA.isL1 = isL1;
  OA.isL2 = isL2;

  /* ---------- 登录 / 注册 / 首次引导 ---------- */
  function showLogin() {
    document.getElementById('loginRoot').hidden = false;
    document.getElementById('appRoot').hidden = true;
  }
  async function enterApp() {
    document.getElementById('loginRoot').hidden = true;
    document.getElementById('appRoot').hidden = false;
    await boot();
    S.helpKey = 'oa_help_v2_' + S.boot.me.id;
    render('dashboard');
    if (S.boot.me.mustChangePassword) passwordModal(true);
    else if (!localStorage.getItem(S.helpKey)) showHelp(true);
  }

  function passwordModal(force) {
    modal({
      title: force ? '首次登录：请修改初始密码' : '修改登录密码',
      closable: !force,
      body: `<div class="tip" style="margin-bottom:12px">初始密码为统一发放，为保障全社数据安全，请改为至少 8 位、含字母与数字的密码。</div>
        <div style="display:flex;flex-direction:column;gap:12px">
          <div class="field"><label>原密码</label><input class="input" id="pwOld" type="password" autocomplete="current-password" /></div>
          <div class="field"><label>新密码</label><input class="input" id="pwNew" type="password" autocomplete="new-password" placeholder="至少 8 位，含字母与数字" /></div>
          <div class="field"><label>确认新密码</label><input class="input" id="pwNew2" type="password" autocomplete="new-password" /></div>
          <div id="pwErr" class="tip bad" style="display:none"></div>
        </div>`,
      footer: `<button class="btn btn-primary" id="pwOk">保存新密码</button>`,
      onMount(m) {
        m.querySelector('#pwOk').addEventListener('click', async () => {
          const oldP = m.querySelector('#pwOld').value, n1 = m.querySelector('#pwNew').value, n2 = m.querySelector('#pwNew2').value;
          const err = m.querySelector('#pwErr');
          const show = (t) => { err.textContent = t; err.style.display = 'flex'; };
          if (n1 !== n2) return show('两次输入的新密码不一致');
          try {
            await api('POST', '/api/auth/password', { oldPassword: oldP, newPassword: n1 });
            toast('密码已更新', 'ok');
            closeModal();
            await reload(S.view);
            if (force) showHelp(true);
          } catch (e) { show(e.message); }
        });
      },
    });
  }
  OA.passwordModal = passwordModal;

  function showHelp(firstTime) {
    const b = S.boot;
    modal({
      title: '使用说明 · 话艺社 OA v3.1',
      wide: true,
      closable: !firstTime,
      body: `
      <div class="tip" style="margin-bottom:14px">三步上手：① 在「工作进度表」登记任务 → ② 在「工作推进」报名事件、跟踪甘特图/看板 → ③ 在「表单与审批」走流程、在「资料库」取文件。</div>
      <div class="grid2">
        <div>
          <div class="card-title" style="margin:0 0 8px">1. 工作进度表（最常用）</div>
          <div style="font-size:12.5px;color:var(--muted);line-height:1.85">
            点「＋ 登记任务」，依次填：<b>工作计划明细</b>、<b>责任人</b>（可多人）、<b>开始/结束日期</b>、<b>任务等级</b>。四项缺一不可。所属部门按「先选中心 → 再选部门」两级填写，办公室为一级。<br />
            可用一句话让 AI 代填，例如：「12月3号到5号去黄冈拍东垸薪筑素材，三级响应，负责人朱泽霖」。<br />
            任务保存后自动进入甘特图、看板、日历与责任人待办；日期旁的「快捷查看」可看当天任务完成情况。<br />
            导出 CSV 时附带<b>责任人考核</b>：按责任人在全部任务中出现的次数统计参与度、完成数与逾期数。
          </div>
          <div class="card-title" style="margin:16px 0 8px">2. 权限（逐级收紧）</div>
          <div style="font-size:12.5px;color:var(--muted);line-height:1.9">
            <b>一级 · 管理</b>：可修改、上传、下载全部表单与文件，审批与导出全社数据。<br />
            <b>二级 · 部门</b>：可导出本部门内容，下载被许可的文件，审批本中心事项。<br />
            <b>三级 · 执行</b>：可查看、提交申请、报名，不能导出与上传。<br />
            <b>访客</b>：仅查看工作任务与公开通知，不参与审批与内部资料。<br />
            所有级别都可查看全社面板；审批、发布等权限由主席在管理后台逐项授权到具体个人，办公室主任负责组织与日常管理。
          </div>
          <div class="card-title" style="margin:16px 0 8px">组织与议事</div>
          <div style="font-size:12.5px;color:var(--muted);line-height:1.9">
            <b>管理委员会</b>：社长任主席，办公室正副主任为常委，三中心主任为委员；管委会仅作架构展示，不单独设机构。<br />
            <b>常务办公机构</b>：办公室，署理社团任务，下辖三个中心、每中心两个部门。<br />
            <b>项目组</b>：独立、临时的跨部门团队，权限由办公室与主席设置。
          </div>
        </div>
        <div>
          <div class="card-title" style="margin:0 0 8px">3. 会议、通知与周报</div>
          <div style="font-size:12.5px;color:var(--muted);line-height:1.9">
            <b>会议与对接</b>：填会议结论后可「AI 识别」拆成行动项，一键生成任务并同步到工作进度表、甘特图与看板。<br />
            <b>通知公告</b>：主席与办公室可置顶、改范围、按部门发布；财务公开固定排在最后。发布后可推站内消息。<br />
            <b>周报</b>：每周一 08:00 推送填写通知与社团周报（AI 汇总全部职能部门）；每月 1 日推送月复盘提醒。
          </div>
          <div class="card-title" style="margin:16px 0 8px">4. 报名与审批</div>
          <div style="font-size:12.5px;color:var(--muted);line-height:1.9">
            在「工作推进」点事件可报名；责任人审批并抄送其中心主任与办公室，所有审批同时抄送办公室与主席。报名通过后自动进入工作进度表；退出报名需办公室审批。<br />
            财务与用款须<b>主席、办公室主任、三位中心主任</b>全部通过，通过后自动归入通知公告的「财务公开」。
          </div>
          <div class="card-title" style="margin:16px 0 8px">5. 手机上怎么用</div>
          <div style="font-size:12.5px;color:var(--muted);line-height:1.85">
            同一网址即可，界面自适应；左上角「☰」打开导航。甘特图在窄屏切换为横向时间条，看板改为双列。
          </div>
        </div>
      </div>
      <div class="tip ok" style="margin-top:14px">账号与组织问题联系办公室（罗宇 / 朱瑞佳）；系统问题请把截图与操作时间发到办公室。</div>`,
      footer: `<button class="btn btn-primary" id="helpOk">开始使用</button>`,
      onMount(m) {
        m.querySelector('#helpOk').addEventListener('click', () => {
          localStorage.setItem(S.helpKey || ('oa_help_v2_' + (S.boot ? S.boot.me.id : '')), '1');
          closeModal();
        });
      },
    });
  }
  OA.showHelp = showHelp;

  async function loadPublicOrg() {
    try {
      const r = await api('GET', '/api/public/org');
      const box = document.getElementById('rgOrg');
      if (!box) return;
      box.innerHTML = deptPair('rgSel', { centers: r.centers, depts: r.depts, centerLabel: '申请加入中心', deptLabel: '申请加入部门' });
      bindDeptPair('rgSel', { depts: r.depts });
    } catch { /* 忽略 */ }
  }

  function bindLogin() {
    const lg = document.getElementById('loginRoot');
    document.getElementById('btnLogin').addEventListener('click', async () => {
      const u = document.getElementById('lgUser').value.trim();
      const p = document.getElementById('lgPass').value;
      const err = document.getElementById('loginErr');
      if (!u || !p) { err.textContent = '请输入账号与密码'; err.style.display = 'flex'; return; }
      try {
        const r = await api('POST', '/api/auth/login', { username: u, password: p });
        S.token = r.token;
        localStorage.setItem('oa_token', r.token);
        await enterApp();
      } catch (e) { err.textContent = e.message; err.style.display = 'flex'; }
    });
    document.getElementById('lgPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('btnLogin').click(); });
    document.getElementById('btnHelp').addEventListener('click', (e) => { e.preventDefault(); showLoginHelp(); });
    document.getElementById('btnGoRegister').addEventListener('click', (e) => {
      e.preventDefault();
      document.getElementById('loginForm').style.display = 'none';
      document.getElementById('regForm').style.display = 'flex';
      loadPublicOrg();
    });
    document.getElementById('btnBackLogin').addEventListener('click', (e) => {
      e.preventDefault();
      document.getElementById('regForm').style.display = 'none';
      document.getElementById('loginForm').style.display = 'flex';
    });
    document.getElementById('btnRegister').addEventListener('click', async () => {
      const err = document.getElementById('regErr');
      const show = (t) => { err.textContent = t; err.style.display = 'flex'; };
      const body = {
        name: document.getElementById('rgName').value.trim(),
        phone: document.getElementById('rgPhone').value.trim(),
        email: document.getElementById('rgEmail').value.trim(),
        centerId: (document.getElementById('rgSelC') || {}).value || '',
        deptId: (document.getElementById('rgSelD') || {}).value || '',
        note: document.getElementById('rgNote').value.trim(),
      };
      try {
        await api('POST', '/api/register', body);
        document.getElementById('regForm').style.display = 'none';
        document.getElementById('loginForm').style.display = 'flex';
        err.style.display = 'none';
        toast('申请已提交，等待办公室审批', 'ok');
      } catch (e) { show(e.message); }
    });
  }
  function showLoginHelp() {
    modal({
      title: '使用说明 · 话艺社 OA v3.1',
      wide: true,
      body: `<div style="font-size:13px;line-height:1.9;color:var(--ink-2)">
        <p><b>这是什么：</b>黄冈师范学院传媒与影视学院话艺社的全社协同办公系统，覆盖任务登记、工作推进、会议与对接、表单审批、通知、资料库、周报与数据统计。</p>
        <p><b>怎么登录：</b>账号由办公室统一分配（姓名拼音，如 <code>libaiye</code>），初始密码 <b>Oa@123456</b>，首次登录强制改密；没有账号可点「申请加入」提交申请，由办公室审批。</p>
        <p><b>谁能看到什么：</b>一级可改全部，二级可导出本部门，三级可查看与报名，访客仅看工作任务与公开通知。所有越权访问会被前后端同时拦截并记入日志。</p>
        <p><b>手机上能用吗：</b>能。同一个网址在手机浏览器打开即可，界面自适应；也可把网页添加到桌面当 App 用。</p>
        <div class="tip">完整版说明在登录后左下角「使用说明」里。</div>
      </div>`,
      footer: `<button class="btn" data-close>知道了</button>`,
    });
  }

  /* ---------- 启动 ---------- */
  document.addEventListener('DOMContentLoaded', async () => {
    bindLogin();
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* 本地 HTTP 或权限限制时忽略 */ });
    }
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
    if (!S.token) { showLogin(); return; }
    try {
      await enterApp();
    } catch (e) {
      localStorage.removeItem('oa_token'); S.token = '';
      showLogin();
    }
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { /* modal 内关闭按钮由 mask 监听处理 */ }
  });
})();


