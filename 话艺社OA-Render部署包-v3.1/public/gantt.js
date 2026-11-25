/* 甘特图组件：原生实现，无第三方库 */
(function () {
  const DAY = 86400000;
  const RT = 34, HEAD = 46;
  const SCALES = { day: 30, week: 12, month: 5, quarter: 2 };
  const STATUS_COLOR = { todo: '#8a93a3', doing: '#1E6FD9', paused: '#F29900', review: '#b3761c', done: '#2E8B47' };
  const STATUS_TEXT = { todo: '未开始', doing: '进行中', paused: '已暂停', review: '待验收', done: '已完成' };
  const LV_TEXT = { normal: '普通', L3: '三级响应', L2: '二级响应', L1: '一级响应' };

  const d2 = (s) => new Date(s + 'T00:00:00');
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (s, n) => { const d = d2(s); d.setDate(d.getDate() + n); return fmt(d); };
  const diff = (a, b) => Math.round((d2(b) - d2(a)) / DAY);
  const wd = (s) => (d2(s).getDay() + 6) % 7; // 周一=0
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const hexA = (hex, a) => {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  };

  function plan(o) {
    const tasks = (o.tasks || []).filter((t) => !t.archived);
    const rows = [];
    if (!tasks.length) return { rows: [], start: o.today, days: 30 };

    if (o.groupBy === 'none') {
      tasks.slice().sort((a, b) => (a.start < b.start ? -1 : 1)).forEach((t) => rows.push({ type: 'task', t }));
    } else {
      const groups = new Map();
      tasks.forEach((t) => {
        const k = o.groupBy === 'project' ? (t.projectId || '__none') : o.groupBy === 'dept' ? (t.deptId || '__none') : (t.assigneeId || '__none');
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(t);
      });
      for (const [k, list] of groups) {
        let name = '未指派', color = '#8b96a6';
        if (o.groupBy === 'project') {
          const p = (o.projects || []).find((x) => x.id === k);
          if (p) { name = p.name; color = p.color; }
        } else if (o.groupBy === 'dept') {
          const dp = (o.depts || []).find((x) => x.id === k);
          if (dp) { name = dp.name; color = '#004098'; }
        } else {
          const u = (o.users || []).find((x) => x.id === k);
          if (u) { name = u.name; color = '#5f7d8c'; }
        }
        list.sort((a, b) => (a.start < b.start ? -1 : 1));
        const collapsed = o.collapsed && o.collapsed.has(k);
        rows.push({ type: 'group', key: k, name, color, count: list.length, collapsed });
        if (!collapsed) list.forEach((t) => rows.push({ type: 'task', t }));
      }
    }

    const min = rows.filter((r) => r.type === 'task').reduce((m, r) => (r.t.start < m ? r.t.start : m), '9999-12-31');
    const max = rows.filter((r) => r.type === 'task').reduce((m, r) => (r.t.due > m ? r.t.due : m), '0000-01-01');
    let start = addDays(min, -3);
    if (o.today < start) start = addDays(o.today, -2);
    let end = addDays(max, 10);
    if (o.today > end) end = addDays(o.today, 10);
    const days = diff(start, end) + 1;
    return { rows, start, end, days };
  }

  function build(o) {
    const p = plan(o);
    const dayW = SCALES[o.zoom] || SCALES.week;
    const totalW = Math.max(p.days * dayW, 400);
    const leftW = o.narrow ? 150 : (o.leftW || 250);

    const rowTop = (i) => i * RT;
    const xOf = (date) => diff(p.start, date) * dayW;

    const rowIndex = new Map();
    p.rows.forEach((r, i) => { if (r.type === 'task') rowIndex.set(r.t.id, i); });

    /* ---- 表头 ---- */
    const periods = [];
    let cur = null;
    for (let i = 0; i < p.days; i++) {
      const d = d2(addDays(p.start, i));
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!cur || cur.key !== key) {
        cur = { key, x: i * dayW, days: 0, label: `${d.getFullYear()}年${d.getMonth() + 1}月` };
        periods.push(cur);
      }
      cur.days++;
    }
    const periodsHtml = periods.map((s) => `<div class="g-period" style="left:${s.x}px;width:${s.days * dayW}px">${s.label}</div>`).join('');

    let ticks = '';
    const step = dayW >= 24 ? 1 : dayW >= 8 ? 7 : dayW >= 3 ? 7 : 30;
    for (let i = 0; i < p.days; i++) {
      const ds = addDays(p.start, i);
      let show = false;
      if (step === 1) show = true;
      else if (step === 7) show = wd(ds) === 0;
      else show = d2(ds).getDate() === 1;
      if (!show) continue;
      const d = d2(ds);
      const label = step === 30 ? `${d.getMonth() + 1}月` : `${d.getMonth() + 1}/${d.getDate()}`;
      const weekendCls = dayW >= 8 && wd(ds) >= 5 ? ' weekend' : '';
      ticks += `<div class="g-tick${weekendCls}" style="left:${i * dayW}px;width:${step * dayW}px">${label}</div>`;
    }

    const todayX = xOf(o.today);
    const todayHtml = o.today >= p.start && o.today <= addDays(p.end, 1)
      ? `<div class="g-today-chip" style="left:${todayX}px">今天</div>` : '';

    /* ---- 左侧行 ---- */
    const sideHtml = p.rows.map((r) => {
      if (r.type === 'group') {
        return `<div class="g-group" data-group="${esc(r.key)}">
          <span class="caret">${r.collapsed ? '▸' : '▾'}</span>
          <span class="dot" style="background:${r.color}"></span>
          <span class="name">${esc(r.name)}</span>
          <span class="cnt">${r.count}</span>
        </div>`;
      }
      const who = (o.users || []).find((u) => u.id === r.t.assigneeId);
      const overdue = r.t.status !== 'done' && r.t.due < o.today;
      return `<div class="g-row${r.t.milestone ? ' is-milestone' : ''}" data-task="${esc(r.t.id)}" title="${esc(r.t.title)}｜${r.t.start} → ${r.t.due}">
        <span class="dot" style="background:${overdue ? '#c2413b' : STATUS_COLOR[r.t.status] || '#8a93a3'}"></span>
        <span class="t">${esc(r.t.title)}</span>
        ${overdue ? '<i class="late">延期</i>' : ''}
        <span class="who">${esc(who ? who.name : '')}</span>
      </div>`;
    }).join('');

    /* ---- 画布 ---- */
    let bands = '', weekends = '', bars = '', labels = '';
    p.rows.forEach((r, i) => {
      if (r.type === 'group') {
        bands += `<div class="g-band" style="top:${rowTop(i)}px"></div>`;
      }
    });
    if (dayW >= 8) {
      for (let i = 0; i < p.days; i++) {
        const ds = addDays(p.start, i);
        if (wd(ds) >= 5) weekends += `<div class="g-we" style="left:${i * dayW}px;width:${dayW}px"></div>`;
      }
    }

    p.rows.forEach((r, i) => {
      if (r.type !== 'task') return;
      const t = r.t;
      const proj = (o.projects || []).find((x) => x.id === t.projectId);
      const color = (proj && proj.color) || '#5f7d8c';
      const left = xOf(t.start);
      const w = Math.max((diff(t.start, t.due) + 1) * dayW - 1.5, 5);
      const top = rowTop(i) + (RT - 20) / 2;
      const overdue = t.status !== 'done' && t.due < o.today && t.due < o.today;
      const tip = `${t.title}\n${t.start} → ${t.due}　进度 ${t.progress}%　${STATUS_TEXT[t.status] || ''}`;
      if (t.milestone && dayW < 12) {
        const cx = left + 4;
        bars += `<div class="g-ms" data-task="${esc(t.id)}" style="left:${cx - 6}px;top:${top + 3}px" title="${esc(tip)}"></div>`;
      } else {
        bars += `<div class="g-bar${overdue ? ' overdue' : ''}${t.status === 'done' ? ' done' : ''}" data-task="${esc(t.id)}"
          style="left:${left}px;top:${top}px;width:${w}px;background:${hexA(color, .16)};border:1px solid ${hexA(color, .45)}"
          title="${esc(tip)}">
          <div class="g-fill" style="width:${Math.max(t.progress, 0)}%;background:${color}"></div>
          <div class="g-h l"></div><div class="g-h r"></div>
        </div>`;
      }
      // 任务名已在左侧固定列显示，画布上不再重复画文字标签，避免与“延期”标签重叠
    });

    /* ---- 依赖连线 ---- */
    let paths = '';
    (o.deps || []).forEach((d) => {
      const a = rowIndex.get(d.predId), b = rowIndex.get(d.taskId);
      if (a == null || b == null) return;
      const pred = o.tasks.find((t) => t.id === d.predId);
      const succ = o.tasks.find((t) => t.id === d.taskId);
      if (!pred || !succ) return;
      const x1 = xOf(pred.due) + dayW - 1;
      const y1 = rowTop(a) + RT / 2;
      const x2 = xOf(succ.start) - 2;
      const y2 = rowTop(b) + RT / 2;
      const mid = x2 - x1 > 14 ? x1 + 9 : x1 + 4;
      paths += `<path d="M${x1},${y1} H${mid} V${y2} H${x2 - 5}" stroke="#b9c3d0" stroke-width="1.2" fill="none"/>
        <path d="M${x2},${y2} L${x2 - 6},${y2 - 3.6} L${x2 - 6},${y2 + 3.6} Z" fill="#b9c3d0"/>`;
    });

    const h = p.rows.length * RT;

    const html = `
    <div class="gantt-inner" style="width:${leftW + totalW}px">
      <div class="g-head">
        <div class="g-head-left" style="width:${leftW}px">任务</div>
        <div class="g-head-right" style="width:${totalW}px">${periodsHtml}${ticks}${todayHtml}</div>
      </div>
      <div class="g-body">
        <div class="g-side" style="width:${leftW}px">${sideHtml}</div>
        <div class="g-canvas" style="width:${totalW}px;height:${h}px">
          ${weekends}${bands}
          <div class="g-today-line" style="left:${todayX}px"></div>
          <svg class="g-arrows" width="${totalW}" height="${h}">${paths}</svg>
          ${bars}${labels}
        </div>
      </div>
    </div>`;

    return { html, plan: p, dayW, totalW, leftW, h, rowIndex, rowTop };
  }

  /* ---- 导出 SVG ---- */
  function exportSvg(o) {
    const p = plan(o);
    const dayW = 4.4, leftW = 230, totalW = Math.max(p.days * dayW, 400);
    const h = p.rows.length * RT + HEAD + 16;
    const W = leftW + totalW + 20;
    const xOf = (d) => diff(p.start, d) * dayW;
    let out = '';
    const rowIndex = new Map();
    p.rows.forEach((r, i) => { if (r.type === 'task') rowIndex.set(r.t.id, i); });

    // 表头月份
    let curKey = null, curX = 0, curDays = 0, periods = [];
    for (let i = 0; i < p.days; i++) {
      const d = d2(addDays(p.start, i));
      const k = `${d.getFullYear()}-${d.getMonth()}`;
      if (k !== curKey) { if (curKey) periods.push({ x: curX, days: curDays, label: lastLabel }); curKey = k; curX = i * dayW; curDays = 0; }
      var lastLabel = `${d.getFullYear()}年${d.getMonth() + 1}月`;
      curDays++;
    }
    if (curKey) periods.push({ x: curX, days: curDays, label: lastLabel });

    const parts = [];
    parts.push(`<rect x="0" y="0" width="${W}" height="${h}" fill="#ffffff"/>`);
    parts.push(`<rect x="0" y="0" width="${W}" height="${HEAD}" fill="#fafbfc"/>`);
    parts.push(`<line x1="0" y1="${HEAD}" x2="${W}" y2="${HEAD}" stroke="#e6e9ef"/>`);
    parts.push(`<line x1="${leftW + 10}" y1="0" x2="${leftW + 10}" y2="${h}" stroke="#e6e9ef"/>`);
    parts.push(`<text x="14" y="28" font-size="12" fill="#6d7787" font-weight="600">任务</text>`);
    periods.forEach((s) => {
      const x = leftW + 10 + s.x;
      parts.push(`<line x1="${x}" y1="0" x2="${x}" y2="${HEAD}" stroke="#f0f2f6"/>`);
      parts.push(`<text x="${x + 6}" y="22" font-size="11.5" fill="#3d4757" font-weight="600">${esc(s.label)}</text>`);
    });

    p.rows.forEach((r, i) => {
      const y = HEAD + i * RT;
      if (r.type === 'group') {
        parts.push(`<rect x="0" y="${y}" width="${W}" height="${RT}" fill="#f7f9fb"/>`);
        parts.push(`<rect x="10" y="${y + RT / 2 - 4}" width="8" height="8" rx="2" fill="${r.color}"/>`);
        parts.push(`<text x="24" y="${y + RT / 2 + 4}" font-size="12" fill="#3d4757" font-weight="600">${esc(r.name)}（${r.count}）</text>`);
        return;
      }
      const t = r.t;
      const proj = (o.projects || []).find((x) => x.id === t.projectId);
      const color = (proj && proj.color) || '#5f7d8c';
      const x = leftW + 10 + xOf(t.start);
      const w = Math.max((diff(t.start, t.due) + 1) * dayW, 4);
      const by = y + (RT - 14) / 2;
      parts.push(`<circle cx="16" cy="${y + RT / 2}" r="3" fill="${STATUS_COLOR[t.status] || '#8a93a3'}"/>`);
      parts.push(`<text x="26" y="${y + RT / 2 + 4}" font-size="11.5" fill="#1c2530">${esc(t.title.length > 16 ? t.title.slice(0, 15) + '…' : t.title)}</text>`);
      parts.push(`<rect x="${x}" y="${by}" width="${w}" height="14" rx="4" fill="${hexA(color, .9)}"/>`);
      if (t.progress > 0) parts.push(`<rect x="${x}" y="${by}" width="${w * t.progress / 100}" height="14" rx="4" fill="${color}"/>`);
      if (t.progress > 0) parts.push(`<rect x="${x}" y="${by}" width="${w * t.progress / 100}" height="14" rx="4" fill="#ffffff" opacity="0.28"/>`);
      parts.push(`<text x="${x + w + 5}" y="${by + 11}" font-size="10.5" fill="#6d7787">${t.progress}%</text>`);
    });

    (o.deps || []).forEach((d) => {
      const a = rowIndex.get(d.predId), b = rowIndex.get(d.taskId);
      if (a == null || b == null) return;
      const pred = o.tasks.find((t) => t.id === d.predId), succ = o.tasks.find((t) => t.id === d.taskId);
      if (!pred || !succ) return;
      const x1 = leftW + 10 + xOf(pred.due) + dayW;
      const y1 = HEAD + a * RT + RT / 2;
      const x2 = leftW + 10 + xOf(succ.start) - 2;
      const y2 = HEAD + b * RT + RT / 2;
      const mid = x1 + Math.min(9, Math.max(3, (x2 - x1) / 2));
      parts.push(`<path d="M${x1},${y1} H${mid} V${y2} H${x2 - 4}" stroke="#b9c3d0" stroke-width="1.1" fill="none"/>
        <path d="M${x2},${y2} L${x2 - 5},${y2 - 3.2} L${x2 - 5},${y2 + 3.2} Z" fill="#b9c3d0"/>`);
    });

    const tx = leftW + 10 + xOf(o.today);
    if (o.today >= p.start && o.today <= p.end) {
      parts.push(`<line x1="${tx}" y1="${HEAD}" x2="${tx}" y2="${h - 8}" stroke="#e0584f" stroke-width="1.4"/>`);
      parts.push(`<text x="${tx + 3}" y="${HEAD + 12}" font-size="9.5" fill="#e0584f">今天</text>`);
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" font-family="-apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif">${parts.join('')}</svg>`;
    return { svg, w: W, h };
  }

  /* ---- 移动端列表 ---- */
   function mobileList(o) {
    const tasks = (o.tasks || []).filter((t) => !t.archived).slice().sort((a, b) => (a.start < b.start ? -1 : 1));
    if (!tasks.length) return '<div class="empty">当前筛选下没有任务</div>';
    const min = tasks.reduce((m, t) => (t.start < m ? t.start : m), tasks[0].start);
    const max = tasks.reduce((m, t) => (t.due > m ? t.due : m), tasks[0].due);
    const span = Math.max(diff(min, max) + 1, 1);
    return `<div class="gm-list">${tasks.map((t) => {
      const p = (o.projects || []).find((x) => x.id === t.projectId);
      const color = (p && p.color) || '#5f7d8c';
      const u = (o.users || []).find((x) => x.id === t.assigneeId);
      const l = (diff(min, t.start) / span) * 100;
      const w = Math.max((diff(t.start, t.due) + 1) / span * 100, 3);
      const overdue = t.status !== 'done' && t.due < o.today;
      return `<div class="gm-item" data-task="${esc(t.id)}">
        <div class="gm-top">
          <span class="dot" style="width:8px;height:8px;border-radius:50%;background:${STATUS_COLOR[t.status] || '#8a93a3'};flex:none"></span>
          <span class="gm-title">${esc(t.title)}</span>
          <span class="lv lv-${t.taskLevel || 'normal'}">${LV_TEXT[t.taskLevel] || '普通'}</span>
        </div>
        <div class="gm-meta">
          <span>${esc(p ? p.name : '')}</span><span>·</span><span>${esc(u ? u.name : '未指派')}</span>
          <span style="margin-left:auto;color:${overdue ? '#bf3a34' : '#9aa3b2'}">${t.start.slice(5)} → ${t.due.slice(5)}</span>
        </div>
        <div class="gm-bar"><i style="left:${l}%;width:${w}%;background:${color}"></i></div>
        <div class="gm-meta"><span>进度 ${t.progress}%　${STATUS_TEXT[t.status] || ''}</span>${overdue ? '<span style="margin-left:auto;color:#bf3a34">已逾期</span>' : ''}</div>
      </div>`;
    }).join('')}</div>`;
  }

  /* ---- 挂载 ---- */
  function mount(container, opts) {
    const state = {
      o: opts,
      dayW: 0,
      tip: null,
      dragging: null,
    };
    const narrow = container.clientWidth < 720 && opts.zoom !== 'day';
    if (container.clientWidth < 720) {
      container.innerHTML = `<div class="gantt-mmob">${mobileList(opts)}</div>`;
      container.querySelectorAll('[data-task]').forEach((el) => {
        el.addEventListener('click', () => opts.onOpen && opts.onOpen(el.dataset.task));
      });
      return { refresh(n) { mount(container, n); }, svg: () => exportSvg(opts) };
    }

    const built = build({ ...opts, narrow: container.clientWidth < 900 });
    container.innerHTML = built.html;

    const canvas = container.querySelector('.g-canvas');
    const inner = container.querySelector('.gantt-inner');

    // 分组折叠
    container.querySelectorAll('.g-group').forEach((el) => {
      el.addEventListener('click', () => {
        const k = el.dataset.group;
        if (opts.collapsed.has(k)) opts.collapsed.delete(k); else opts.collapsed.add(k);
        opts.onToggleGroup && opts.onToggleGroup();
      });
    });

    // 任务点击
    container.querySelectorAll('.g-row').forEach((el) => {
      el.addEventListener('click', () => opts.onOpen && opts.onOpen(el.dataset.task));
    });
    container.querySelectorAll('.g-lbl').forEach((el) => el.addEventListener('click', () => {}));

    // 拖拽
    const tipEl = document.createElement('div');
    tipEl.className = 'g-drag-tip';
    document.body.appendChild(tipEl);

    function bindDrag(el, task, isMs) {
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        let mode = 'move';
        if (!isMs) {
          const ox = e.clientX - rect.left;
          if (ox < 9) mode = 'start';
          else if (ox > rect.width - 9) mode = 'due';
        }
        const startX = e.clientX;
        const origStart = task.start, origDue = task.due;
        const baseLeft = parseFloat(el.style.left) || 0;
        const baseW = rect.width;
        const dayW = built.dayW;
        let moved = false;
        const onMove = (ev) => {
          const dx = ev.clientX - startX;
          if (Math.abs(dx) > 2) moved = true;
          const dd = Math.round(dx / dayW);
          let ns = origStart, nd = origDue;
          if (mode === 'move') { ns = addDays(origStart, dd); nd = addDays(origDue, dd); }
          else if (mode === 'start') { ns = addDays(origStart, dd); if (diff(ns, origDue) < 0) ns = origDue; }
          else { nd = addDays(origDue, dd); if (diff(origStart, nd) < 0) nd = origStart; }
          if (mode === 'move' || mode === 'due') {
            el.style.left = (baseLeft + (mode === 'move' ? dd * dayW : 0)) + 'px';
            if (mode === 'due') el.style.width = Math.max((diff(ns, nd) + 1) * dayW - 1.5, 5) + 'px';
          } else {
            el.style.left = (baseLeft + dd * dayW) + 'px';
            el.style.width = Math.max((diff(ns, nd) + 1) * dayW - 1.5, 5) + 'px';
          }
          tipEl.style.display = 'block';
          tipEl.style.left = (ev.clientX + 14) + 'px';
          tipEl.style.top = (ev.clientY - 30) + 'px';
          tipEl.textContent = `${ns} → ${nd}（${diff(ns, nd) + 1} 天）`;
          el.dataset.ns = ns; el.dataset.nd = nd;
          el.dataset.moved = '1';
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          tipEl.style.display = 'none';
          document.body.style.cursor = '';
          const ns = el.dataset.ns, nd = el.dataset.nd;
          delete el.dataset.ns; delete el.dataset.nd;
          if (!moved || !ns || !nd || (ns === task.start && nd === task.due)) {
            if (!moved) opts.onOpen && opts.onOpen(task.id);
            opts.refresh && opts.refresh();
            return;
          }
          opts.onSchedule && opts.onSchedule(task, { start: ns, due: nd }, opts.refresh);
        };
        document.body.style.cursor = mode === 'move' ? 'grabbing' : 'ew-resize';
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }

    container.querySelectorAll('.g-bar').forEach((el) => {
      const t = opts.tasks.find((x) => x.id === el.dataset.task);
      if (t) bindDrag(el, t, false);
    });
    container.querySelectorAll('.g-ms').forEach((el) => {
      const t = opts.tasks.find((x) => x.id === el.dataset.task);
      if (t) bindDrag(el, t, true);
    });

    // 初始滚动到"今天"附近
    const scroll = container.querySelector('.gantt-scroll');
    return {
      refresh(next) { mount(container, next); },
      svg: () => exportSvg(opts),
      plan,
    };
  }

  window.Gantt = { mount, exportSvg, mobileList, plan, STATUS_COLOR, STATUS_TEXT };
})();


