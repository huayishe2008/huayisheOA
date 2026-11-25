/* ============ 3.9 工作进度填报表 ============ */
(function () {
  const U = OA.util;
  let MONTH = '';
  let SCOPE = 'month'; // month | all
  const F = { level: '', status: '', dept: '', assignee: '', q: '' };

  const pad = (n) => String(n).padStart(2, '0');
  function curMonth() {
    if (MONTH) return MONTH;
    const t = (OA.S.boot && OA.S.boot.today) || new Date().toISOString().slice(0, 10);
    const q = /^(\d{4})-(\d{2})/.exec(t);
    MONTH = `${q[1]}-${q[2]}`;
    return MONTH;
  }
  function monthRange(m) {
    const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
    const last = new Date(y, mo, 0).getDate();
    return [`${m}-01`, `${m}-${pad(last)}`];
  }
  function inMonth(t, m) {
    const [s, e] = monthRange(m);
    return t.start <= e && t.due >= s;
  }
  function stars(sel) {
    return `<span class="stars" data-stars="${sel}">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= sel ? 'on' : ''}" data-v="${i}">★</i>`).join('')}</span>`;
  }
  function assigneeChips(t) {
    const list = (t.assignees || []).map((id) => `<span class="chip">${U.avatar(U.user(id), 20)}${OA.h(U.userName(id))}</span>`);
    return `<div class="chips">${list.slice(0, 3).join('')}${list.length > 3 ? `<span class="chip more">+${list.length - 3}</span>` : ''}</div>`;
  }
  function locHtml(t) {
    if (!t.location) return '<span style="color:var(--faint)">—</span>';
    return `<span class="loc" title="${OA.h(t.location)}">📍 ${OA.h(t.location.replace(/^中国/, ''))}</span>`;
  }

  /* ---------- 日历 ---------- */
  function calendarHTML(m, tasks) {
    const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
    const first = new Date(y, mo - 1, 1);
    const days = new Date(y, mo, 0).getDate();
    const startW = first.getDay() === 0 ? 7 : first.getDay();
    const cells = [];
    for (let i = 1; i < startW; i++) cells.push('<div></div>');
    const has = new Set();
    tasks.forEach((t) => { if (t.start >= `${m}-01` && t.start <= monthRange(m)[1]) has.add(t.start); });
    for (let d = 1; d <= days; d++) {
      const ds = `${m}-${pad(d)}`;
      const isToday = ds === OA.S.boot.today;
      cells.push(`<div class="${isToday ? 'today ' : ''}${has.has(ds) ? 'has' : ''}" data-day="${ds}"><span class="d">${d}</span></div>`);
    }
    return `<div class="cal">
      <div class="cal-head"><b>${y} 年 ${mo} 月</b><button class="btn btn-ghost btn-sm" data-day-today style="height:24px;padding:0 8px;margin-left:auto">快捷查看今日</button></div>
      <div style="font-size:11px;color:var(--faint);padding:5px 12px 7px;border-bottom:1px solid var(--line-soft)">点日期查看当日任务（完成 / 未完成）</div>
      <div class="cal-grid">${['一', '二', '三', '四', '五', '六', '日'].map((w) => `<div class="head">${w}</div>`).join('')}${cells.join('')}</div>
    </div>`;
  }

  /* ---------- 每周重点：办公室 + 各中心周工作表 ---------- */
  function weekRowsHtml(data, editable, keyPrefix) {
    return [1, 2, 3, 4].map((i) => {
      const key = 'w' + i;
      return `<div class="wk"><span>第${i}周</span>${editable
        ? `<textarea class="textarea" data-wk="${key}" data-wk-src="${keyPrefix}" placeholder="本周工作（负责人填写，全员可见）">${OA.h(data[key] || '')}</textarea>`
        : `<div style="font-size:12.5px;color:var(--ink-2);line-height:1.7;min-height:24px">${OA.h(data[key] || '—')}</div>`}</div>`;
    }).join('');
  }
  function weeklyHTML() {
    const b = OA.S.boot;
    const w = b.weekly || { byDept: {}, byCenter: {} };
    const me = b.me;
    const isTop = !!me.isTop;
    const officeName = '办公室';
    const officeData = (w.byDept && w.byDept.D0) || {};
    const canOffice = isTop || me.role === 'office' || me.role === 'deputy';
    const office = `<div class="card weekly">
      <div class="card-head"><div class="card-title">每周重点 · 办公室</div>
        ${canOffice ? '<button class="btn btn-primary btn-sm" data-wk-save data-wk-scope="office">保存</button>' : '<span style="font-size:11.5px;color:var(--faint)">办公室维护 · 全员可见</span>'}</div>
      <div class="card-pad">${weekRowsHtml(officeData, canOffice, 'office')}</div>
    </div>`;
    const centers = (b.org.centers || []).map((c) => {
      const data = (w.byCenter && w.byCenter[c.id]) || {};
      const canEdit = isTop || (me.role === 'center' && me.centerId === c.id);
      return `<div class="card weekly">
        <div class="card-head"><div class="card-title">${OA.h(c.name)} · 周工作表</div>
          ${canEdit ? `<button class="btn btn-primary btn-sm" data-wk-save data-wk-scope="${OA.h(c.id)}">保存</button>` : `<span style="font-size:11.5px;color:var(--faint)">${OA.h(c.leaderId ? U.userName(c.leaderId) : '中心主任')}维护</span>`}</div>
        <div class="card-pad">${weekRowsHtml(data, canEdit, c.id)}</div>
      </div>`;
    }).join('');
    return `<div style="margin-top:18px">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        <div style="font-size:15px;font-weight:650">每周重点工作表</div>
        <span style="font-size:11.5px;color:var(--faint)">办公室填写全社每周重点，各中心主任填写本中心本周工作；全员可见</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px">${office}${centers}</div>
    </div>`;
  }

  /* ---------- 统计条 ---------- */
  function statsHTML(list) {
    const done = list.filter((t) => t.status === 'done').length;
    const doing = list.filter((t) => t.status === 'doing').length;
    const todo = list.filter((t) => t.status === 'todo').length;
    const paused = list.filter((t) => t.status === 'paused').length;
    const pct = list.length ? Math.round((done / list.length) * 100) : 0;
    const max = Math.max(done, doing, todo, paused, 1);
    const bar = (v, c) => `<div class="bar" style="height:${Math.max(6, Math.round((v / max) * 84))}px;width:34px;background:${c}"></div>`;
    return `<div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
        <div class="kpi"><div class="k-label">任务总量</div><div class="k-val">${list.length}<small>项</small></div><div class="k-foot">${curMonth()} 在办窗口</div></div>
        <div class="kpi good"><div class="k-label">已完成</div><div class="k-val">${done}</div><div class="k-foot">完成率 ${pct}%</div></div>
        <div class="kpi"><div class="k-label">进行中</div><div class="k-val" style="color:var(--blue)">${doing}</div><div class="k-foot">未开始 ${todo}｜暂停 ${paused}</div></div>
        <div class="kpi"><div class="k-label">一级响应</div><div class="k-val" style="color:var(--danger)">${list.filter((t) => t.taskLevel === 'L1').length}</div><div class="k-foot">全社督办事项</div></div>
        <div class="kpi"><div class="k-label">涉及项目</div><div class="k-val">${new Set(list.map((t) => t.projectId).filter(Boolean)).size}<small>个</small></div><div class="k-foot">按任务归属统计</div></div>
        <div class="kpi"><div class="k-label">完成率</div><div class="k-val">${pct}<small>%</small></div><div class="k-foot">${done} / ${list.length}</div></div>
      </div>
      <div class="card"><div class="card-pad" style="display:flex;align-items:center;gap:24px;flex-wrap:wrap">
        <div class="bars3d" style="flex:1;min-width:260px">
          <div class="col"><div class="v">${done}</div>${bar(done, '#004098')}<div class="n">已完成</div></div>
          <div class="col"><div class="v">${doing}</div>${bar(doing, '#1E6FD9')}<div class="n">进行中</div></div>
          <div class="col"><div class="v">${todo}</div>${bar(todo, '#9AA6B5')}<div class="n">未开始</div></div>
          <div class="col"><div class="v">${paused}</div>${bar(paused, '#F29900')}<div class="n">已暂停</div></div>
        </div>
        <div class="ring-wrap"><div class="ring" style="--p:${pct}"><b><div>${pct}<span>%</span></div></b></div>
          <div style="font-size:12px;color:var(--muted);line-height:1.9">本月完成率<br /><b style="color:var(--navy)">${done}</b> / ${list.length} 项<br />逾期 ${list.filter((t) => t.status !== 'done' && t.due < OA.S.boot.today).length} 项</div>
        </div>
      </div></div>`;
  }

  /* ---------- 任务表 ---------- */
  function tableHTML(list) {
    const canCreate = OA.S.boot.me.level <= 2;
    const canExport = OA.S.boot.me.level <= 2;
    return `<div class="card">
      <div class="card-head" style="flex-wrap:wrap;gap:8px">
        <div class="card-title">工作进度明细</div>
        <div class="toolbar" style="margin-left:auto">
          <select class="select" data-f="level" style="height:30px;font-size:12.5px">
            <option value="">全部等级</option><option value="normal">普通</option><option value="L3">三级响应</option><option value="L2">二级响应</option><option value="L1">一级响应</option>
          </select>
          <select class="select" data-f="status" style="height:30px;font-size:12.5px">
            <option value="">全部状态</option><option value="todo">未开始</option><option value="doing">进行中</option><option value="paused">已暂停</option><option value="done">已完成</option>
          </select>
          <select class="select" data-f="dept" style="height:30px;font-size:12.5px">
            ${U.deptFilterOptions(F.dept)}
          </select>
          <input class="input" data-f="q" placeholder="关键词" style="height:30px;width:110px;font-size:12.5px;display:none" />
          <!-- 关键词检索交给顶部全局搜索，表格工具条只保留筛选、导出与登记 -->
          <button class="btn btn-sm" data-act="export" style="${canExport ? '' : 'display:none'}">导出</button>
          <button class="btn btn-primary btn-sm" data-act="new" style="${canCreate ? '' : 'display:none'}">＋ 登记任务</button>
        </div>
      </div>
      <div class="table-wrap ptable wide" style="max-height:560px">
        <table>
          <thead><tr>
            <th style="width:82px">工作位置</th><th style="min-width:160px">工作计划明细</th><th style="width:116px">责任人</th>
            <th style="width:68px">开始</th><th style="width:68px">结束</th><th style="width:80px">进度</th>
            <th style="width:72px">状态</th><th style="width:62px">重要</th><th style="width:88px">等级</th>
          </tr></thead>
          <tbody>
            ${list.length ? list.map((t) => `<tr data-task="${OA.h(t.id)}" style="cursor:pointer">
              <td>${locHtml(t)}</td>
              <td><div class="t-title">${OA.h(t.title)}${t.milestone ? ' <span class="tag tag-review">里程碑</span>' : ''}${t.aiSource ? ' <span class="tag tag-doing">AI</span>' : ''}</div>
                <div style="font-size:11px;color:var(--faint);margin-top:2px">${OA.h(U.deptName(t.deptId))} · ${OA.h((U.project(t.projectId) || {}).name || '未关联项目')}${t.remark ? ` · <span title="${OA.h(t.remark)}">${OA.h(t.remark.slice(0, 12))}${t.remark.length > 12 ? '…' : ''}</span>` : ''}</div></td>
              <td>${assigneeChips(t)}</td>
              <td style="white-space:nowrap">${U.md(t.start)}</td>
              <td style="white-space:nowrap;color:${t.status !== 'done' && t.due < OA.S.boot.today ? 'var(--danger)' : 'inherit'}">${U.md(t.due)}</td>
              <td><span class="bar"><i style="width:${t.progress}%"></i></span><span class="pg">${t.progress}%</span></td>
              <td><span class="tag ${(U.STATUS[t.status] || U.STATUS.todo).c}">${(U.STATUS[t.status] || U.STATUS.todo).t}</span></td>
              <td>${stars(t.stars)}</td>
              <td><span class="lv ${(U.LV[t.taskLevel] || U.LV.normal).c}">${(U.LV[t.taskLevel] || U.LV.normal).t}</span></td>
            </tr>`).join('') : `<tr><td colspan="9"><div class="empty">本月还没有任务，点「＋ 登记任务」开始</div></td></tr>`}
          </tbody>
        </table>
      </div>
      <div style="padding:8px 14px;font-size:11.5px;color:var(--faint);border-top:1px solid var(--line-soft)">共 ${list.length} 条｜点击任意一行查看/修改｜导出会附导出人、时间与筛选条件水印</div>
    </div>`;
  }

  function filtered() {
    const b = OA.S.boot;
    let list = b.tasks.filter((t) => (SCOPE === 'month' ? inMonth(t, curMonth()) : true));
    if (F.level) list = list.filter((t) => t.taskLevel === F.level);
    if (F.status) list = list.filter((t) => t.status === F.status);
    if (F.dept) list = list.filter((t) => t.deptId === F.dept);
    if (F.assignee) list = list.filter((t) => (t.assignees || []).includes(F.assignee));
    if (F.q) { const q = F.q.toLowerCase(); list = list.filter((t) => (t.title + t.desc + t.remark + t.location).toLowerCase().includes(q)); }
    return list.slice().sort((a, b2) => (a.start < b2.start ? -1 : a.start > b2.start ? 1 : a.due < b2.due ? -1 : 1));
  }

  OA.views.progress = function (root) {
    const b = OA.S.boot;
    const m = curMonth();
    const allMonth = b.tasks.filter((t) => inMonth(t, m));
    const list = filtered();
    const monthLabel = `${m.slice(0, 4)}年${Number(m.slice(5))}月`;

    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div class="seg">
          <button class="${SCOPE === 'month' ? 'on' : ''}" data-scope="month">本月（${monthLabel}）</button>
          <button class="${SCOPE === 'all' ? 'on' : ''}" data-scope="all">全部任务</button>
        </div>
        <div class="toolbar" style="margin-left:auto">
          <button class="btn btn-sm" data-month="-1">‹ 上月</button>
          <b style="font-size:13px;min-width:92px;text-align:center">${monthLabel}</b>
          <button class="btn btn-sm" data-month="1">下月 ›</button>
          <button class="btn btn-sm" data-month="0">回到本月</button>
        </div>
      </div>

      ${statsHTML(allMonth)}

      <div class="grid-side">
        <div style="display:flex;flex-direction:column;gap:12px">
          ${calendarHTML(m, allMonth)}
          <div class="tip">完成进度 100% 时会提示置为「已完成」；已完成任务自动锁定，需一级权限解锁才能改。</div>
        </div>
        ${tableHTML(list)}
      </div>
      ${weeklyHTML()}
    </div>`;

    root.querySelectorAll('[data-scope]').forEach((el) => el.addEventListener('click', () => { SCOPE = el.dataset.scope; OA.views.progress(root); }));
    root.querySelectorAll('[data-month]').forEach((el) => el.addEventListener('click', () => {
      const d = Number(el.dataset.month);
      if (!d) { MONTH = ''; curMonth(); } else {
        const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)) + d;
        const nd = new Date(y, mo - 1, 1);
        MONTH = `${nd.getFullYear()}-${pad(nd.getMonth() + 1)}`;
      }
      OA.views.progress(root);
    }));
    root.querySelectorAll('[data-f]').forEach((el) => {
      el.value = F[el.dataset.f] || '';
      const ev = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(ev, () => {
        F[el.dataset.f] = el.value;
        if (ev === 'input') { clearTimeout(el._t); el._t = setTimeout(() => { OA.views.progress(root); const again = root.querySelector(`[data-f="${el.dataset.f}"]`); if (again) { again.focus(); } }, 300); }
        else OA.views.progress(root);
      });
    });
    root.querySelectorAll('[data-act="new"]').forEach((el) => el.addEventListener('click', () => openTask(null)));
    root.querySelectorAll('[data-act="export"]').forEach((el) => el.addEventListener('click', () => exportCsv()));
    root.querySelectorAll('[data-task]').forEach((el) => el.addEventListener('click', () => openTask(el.dataset.task)));
    root.querySelectorAll('.stars').forEach((el) => {
      if (el.dataset.stars) el.style.pointerEvents = 'none';
    });
    root.querySelectorAll('[data-day-today]').forEach((el) => el.addEventListener('click', () => openDay(OA.S.boot.today)));
    root.querySelectorAll('[data-day]').forEach((el) => el.addEventListener('click', () => openDay(el.dataset.day)));
    root.querySelectorAll('[data-wk-save]').forEach((btn) => btn.addEventListener('click', async () => {
      const scope = btn.dataset.wkScope;
      const card = btn.closest('.card');
      const data = {};
      card.querySelectorAll('[data-wk]').forEach((t) => { data[t.dataset.wk] = t.value.trim(); });
      try {
        await OA.api('POST', '/api/weekly', { month: m, centerId: scope === 'office' ? null : scope, data });
        OA.toast(scope === 'office' ? '办公室每周重点已保存' : '中心周工作表已保存', 'ok');
        await OA.reload('progress');
      } catch (e) { OA.toast(e.message, 'err'); }
    }));
    /* 日期快捷查看：当日任务（已完成 / 未完成） */
    function openDay(ds) {
      const list = OA.S.boot.tasks.filter((t) => t.start <= ds && t.due >= ds);
      const done = list.filter((t) => t.status === 'done');
      const undone = list.filter((t) => t.status !== 'done');
      const row = (t) => `<div class="appr" data-dtask="${OA.h(t.id)}" style="cursor:pointer">
        <div class="ap-main"><div class="ap-title" style="font-size:12.5px">${OA.h(t.title)}</div>
        <div class="ap-sub">${OA.h(U.deptName(t.deptId))}｜${U.md(t.start)} → ${U.md(t.due)}｜${(t.assignees || []).map((id) => OA.h(U.userName(id))).join('、')}</div></div>
        <span class="tag ${(U.STATUS[t.status] || U.STATUS.todo).c}">${(U.STATUS[t.status] || U.STATUS.todo).t}</span>
      </div>`;
      OA.modal({
        title: `${ds} 当日任务`,
        body: `<div style="font-size:12px;color:var(--muted);margin-bottom:10px">当日共 ${list.length} 项｜已完成 ${done.length}｜未完成 ${undone.length}</div>
          <div style="font-size:12px;font-weight:600;color:var(--navy);margin:10px 0 4px">未完成（${undone.length}）</div>
          ${undone.map(row).join('') || '<div class="empty">无未完成任务</div>'}
          <div style="font-size:12px;font-weight:600;color:var(--ok);margin:14px 0 4px">已完成（${done.length}）</div>
          ${done.map(row).join('') || '<div class="empty">无已完成任务</div>'}`,
        footer: OA.S.boot.me.level <= 2 ? `<button class="btn btn-primary" data-new-day>＋ 在该日登记任务</button>` : `<button class="btn" data-close>关闭</button>`,
        onMount(m2) {
          m2.querySelectorAll('[data-dtask]').forEach((el) => el.addEventListener('click', () => { OA.closeModal(); openTask(el.dataset.dtask); }));
          const nb = m2.querySelector('[data-new-day]'); if (nb) nb.addEventListener('click', () => { OA.closeModal(); openTask(null, { start: ds }); });
        },
      });
    }
  };

  async function exportCsv() {
    const [s, e] = monthRange(curMonth());
    const q = new URLSearchParams();
    if (F.level) q.set('level', F.level);
    if (F.status) q.set('status', F.status);
    if (F.dept) q.set('deptId', F.dept);
    if (F.assignee) q.set('assignee', F.assignee);
    if (SCOPE === 'month') { q.set('from', s); q.set('to', e); }
    try {
      const res = await OA.api('GET', '/api/export/tasks.csv?' + q.toString());
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `工作进度表-${curMonth()}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      OA.toast('已导出，可用 Excel/WPS 打开', 'ok');
    } catch (err) { OA.toast('导出失败：' + err.message, 'err'); }
  }

  /* ================= 任务弹窗 ================= */
  function openTask(id, preset, override) {
    const b = OA.S.boot;
    const t = id ? b.tasks.find((x) => x.id === id) : null;
    const me = b.me;
    const isNew = !t;
    const base = t ? Object.assign({}, t, override || {}) : Object.assign({
      id: '', title: '', desc: '', location: '', start: (preset && preset.start) || b.today,
      due: (preset && preset.start) || b.today, progress: 0, status: 'todo', taskLevel: 'normal',
      stars: 3, remark: '', assignees: [], projectId: (preset && preset.projectId) || '',
      deptId: (preset && preset.deptId) || me.deptId || (me.centerId ? ((b.org.depts.find((d) => d.centerId === me.centerId) || {}).id || 'D0') : 'D0'),
      milestone: false, locked: false,
    });
    const locked = !!base.locked;
    const myCenter = me.centerId || ((b.org.depts.find((d) => d.id === me.deptId) || {}).centerId || null);
    const tCenter = base.centerId || ((b.org.depts.find((d) => d.id === base.deptId) || {}).centerId || null);
    const readOnly = (!isNew && !(me.level === 1 || (me.level === 2 && tCenter === myCenter && !locked))) || (isNew && me.level >= 3 && !(preset && preset.asSubtask));
    const deptOptions = b.org.depts.filter((d) => me.level === 1 || (me.level === 2 ? d.centerId === myCenter : d.id === me.deptId));
    const centerOptions = b.org.centers.filter((c) => me.level === 1 || c.id === myCenter);
    const projOptions = b.projects.filter((p) => me.level === 1 || p.centerId === me.centerId || p.deptId === me.deptId);
    const predIds = b.deps.filter((d) => d.taskId === base.id).map((d) => d.predId);

    const body = `
      <div class="tip" style="margin-bottom:12px;align-items:center">
        <b style="color:var(--navy)">${isNew ? '新任务登记' : '任务详情'}</b>
        <span style="margin-left:auto;font-size:11.5px">${isNew ? '必填：计划明细 / 责任人 / 起止日期 / 任务等级' : `编号 ${OA.h(base.id)}｜更新 ${U.fmtTime(base.updatedAt)}｜${OA.h(U.userName(base.updatedBy))}`}</span>
      </div>
      <div class="ai-box" style="margin-bottom:14px">
        <h4>✦ AI 代填（自然语言一句话）</h4>
        <div class="hint">例：12月3号到5号去黄冈拍东垸薪筑素材，三级响应，负责人朱泽霖，4星</div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <input class="input" id="aiText" placeholder="说说要做什么、什么时候、谁负责" style="flex:1" ${readOnly ? 'disabled' : ''} />
          <button class="btn" id="aiParse" ${readOnly ? 'disabled' : ''}>解析</button>
        </div>
        <div id="aiOut"></div>
      </div>

      <div class="form-grid">
        <div class="field" style="grid-column:1/-1"><label>工作计划明细 <b style="color:var(--danger)">*</b></label><input class="input" id="tTitle" value="${OA.h(base.title)}" placeholder="如：东垸薪筑申报材料定稿" ${readOnly ? 'disabled' : ''} /></div>
        <div class="field"><label>开始日期 <b style="color:var(--danger)">*</b></label><input class="input" type="date" id="tStart" value="${OA.h(base.start)}" ${readOnly ? 'disabled' : ''} /></div>
        <div class="field"><label>计划结束日期 <b style="color:var(--danger)">*</b></label><input class="input" type="date" id="tDue" value="${OA.h(base.due)}" ${readOnly ? 'disabled' : ''} /></div>
        <div class="field"><label>工作位置</label><div style="display:flex;gap:6px">
          <input class="input" id="tLoc" value="${OA.h(base.location)}" placeholder="中国湖北省黄冈市黄州区" ${readOnly ? 'disabled' : ''} />
          <button class="btn btn-sm" id="locPick" ${readOnly ? 'disabled' : ''}>定位</button>
        </div></div>
        ${OA.deptPair('tDept', { centers: centerOptions, depts: deptOptions, centerId: tCenter || myCenter || '', deptId: base.deptId, disabled: readOnly || me.level === 3, allowOffice: deptOptions.some((d) => d.id === 'D0') })}
        <div class="field"><label>所属项目</label><select class="select" id="tProject" ${readOnly ? 'disabled' : ''}>
          <option value="">未关联项目</option>${projOptions.map((p) => `<option value="${p.id}" ${base.projectId === p.id ? 'selected' : ''}>${OA.h(p.name)}</option>`).join('')}
        </select></div>
        <div class="field"><label>任务等级 <b style="color:var(--danger)">*</b></label><select class="select" id="tLevel" ${readOnly ? 'disabled' : ''}>
          ${Object.entries(U.LV).map(([k, v]) => `<option value="${k}" ${base.taskLevel === k ? 'selected' : ''}>${v.t}</option>`).join('')}
        </select></div>
        <div class="field"><label>责任人 <b style="color:var(--danger)">*</b></label>
          <div id="asgChips" style="min-height:34px;border:1px solid var(--line);border-radius:8px;padding:5px 8px;display:flex;flex-wrap:wrap;gap:5px;align-items:center">
            ${(base.assignees || []).map((id) => `<span class="chip" data-rm="${id}">${U.avatar(U.user(id), 20)}${OA.h(U.userName(id))} ✕</span>`).join('') || '<span style="font-size:12px;color:var(--faint)">点右侧「选人」</span>'}
            ${readOnly ? '' : '<button class="btn btn-sm" id="pickAsg" style="margin-left:auto">选人</button>'}
          </div>
        </div>
        <div class="field"><label>完成状态</label><select class="select" id="tStatus" ${readOnly ? 'disabled' : ''}>
          <option value="todo" ${base.status === 'todo' ? 'selected' : ''}>未开始</option>
          <option value="doing" ${base.status === 'doing' ? 'selected' : ''}>进行中</option>
          <option value="paused" ${base.status === 'paused' ? 'selected' : ''}>已暂停</option>
          <option value="done" ${base.status === 'done' ? 'selected' : ''}>已完成</option>
        </select></div>
        <div class="field"><label>重要登记（星级）</label><div style="height:34px;display:flex;align-items:center">${stars(base.stars || 3)}<span id="starTxt" style="margin-left:8px;font-size:12px;color:var(--muted)">${base.stars || 3} 星</span></div></div>
        <div class="field" style="grid-column:1/-1"><label>完成进度</label>
          <div style="display:flex;align-items:center;gap:10px"><input type="range" min="0" max="100" step="5" id="tProg" value="${base.progress}" style="flex:1" ${readOnly ? 'disabled' : ''} /><b id="progTxt" style="width:44px;text-align:right">${base.progress}%</b></div>
        </div>
        <div class="field" style="grid-column:1/-1"><label>前置任务（甘特图依赖）</label>
          <select class="select" id="tPred" multiple size="3" ${readOnly ? 'disabled' : ''}>
            ${b.tasks.filter((x) => x.id !== base.id).map((x) => `<option value="${x.id}" ${predIds.includes(x.id) ? 'selected' : ''}>${OA.h(x.title)}（${U.md(x.start)}→${U.md(x.due)}）</option>`).join('')}
          </select>
        </div>
        <div class="field" style="grid-column:1/-1"><label>备注</label><input class="input" id="tRemark" value="${OA.h(base.remark)}" placeholder="补充说明、交付物要求等" ${readOnly ? 'disabled' : ''} /></div>
        <div class="field" style="grid-column:1/-1">
          <label style="display:flex;align-items:center;gap:8px;font-weight:400;font-size:12.5px"><input type="checkbox" id="tMs" ${base.milestone ? 'checked' : ''} ${readOnly ? 'disabled' : ''} /> 标记为里程碑（甘特图上显示为菱形）</label>
          ${me.level === 1 && !isNew ? `<label style="display:flex;align-items:center;gap:8px;font-weight:400;font-size:12.5px;margin-top:6px"><input type="checkbox" id="tLock" ${base.locked ? 'checked' : ''} /> 锁定编辑（已完成任务建议锁定）</label>` : ''}
        </div>
        ${(!readOnly && me.level === 3 && !isNew) ? `<div class="field" style="grid-column:1/-1"><label>修改说明（改日期/责任人/等级必填）</label><input class="input" id="tReason" placeholder="如：拍摄延期，改到 12/08" /></div>` : ''}
      </div>
      <div id="tErr" class="tip bad" style="display:none;margin-top:12px"></div>
      ${(!isNew && !readOnly) ? `<div class="tip" style="margin-top:12px">保存后会自动向责任人推送任务通知${base.taskLevel === 'L1' ? '，并同步通知社长、办公室与中心主任' : ''}；同时更新甘特图、看板与日历。</div>` : ''}
      ${locked ? '<div class="tip warn" style="margin-top:12px">该任务已完成并锁定，如需修改请由一级权限解锁（解锁会留痕）。</div>' : ''}
    `;

    const footer = readOnly
      ? `<button class="btn" data-close>关闭</button>`
      : `<button class="btn" data-close>取消</button>
         ${(!isNew && me.level === 1) ? `<button class="btn btn-ghost" id="tArchive">${base.archived ? '恢复' : '归档'}</button>` : ''}
         <button class="btn btn-primary" id="tSave">${isNew ? '保存并通知责任人' : '保存修改'}</button>`;

    const m = OA.modal({ title: isNew ? '登记新任务' : '任务详情', body, wide: true, footer, onMount: mount });

    function mount(mask) {
      const $ = (s) => mask.querySelector(s);
      const asg = new Set(base.assignees || []);
      let st = base.stars || 3;
      const deptSel = OA.bindDeptPair('tDept', { depts: deptOptions });

      function refreshChips() {
        const box = $('#asgChips');
        const btn = box.querySelector('#pickAsg');
        box.querySelectorAll('[data-rm]').forEach((x) => x.remove());
        const html = [...asg].map((id) => `<span class="chip" data-rm="${id}">${U.avatar(U.user(id), 20)}${OA.h(U.userName(id))} ✕</span>`).join('');
        if (btn) btn.insertAdjacentHTML('beforebegin', html);
        else if (!html) box.innerHTML = '<span style="font-size:12px;color:var(--faint)">未指定</span>';
        box.querySelectorAll('[data-rm]').forEach((c) => c.addEventListener('click', () => { asg.delete(c.dataset.rm); refreshChips(); }));
      }
      refreshChips();

      if ($('#pickAsg')) $('#pickAsg').addEventListener('click', () => {
        const old = $('#asgPanel');
        if (old) { old.remove(); return; }
        const users = OA.S.boot.users;
        const groups = {};
        users.forEach((u) => { const k = u.deptId || '__c'; (groups[k] = groups[k] || []).push(u); });
        const panel = document.createElement('div');
        panel.id = 'asgPanel';
        panel.style = 'border:1px solid var(--line);border-radius:8px;padding:9px 10px;margin-top:7px;max-height:200px;overflow:auto;background:#fff;box-shadow:0 6px 18px -12px rgba(16,30,50,.3)';
        panel.innerHTML = Object.entries(groups).map(([dept, list]) => `<div style="margin-bottom:7px">
          <div style="font-size:11px;color:var(--faint);margin-bottom:4px">${OA.h(U.deptName(dept) || '中心')}</div>
          <div style="display:flex;flex-wrap:wrap;gap:5px">${list.map((u) => `<label style="display:inline-flex;align-items:center;gap:3px;border:1px solid var(--line-soft);border-radius:16px;padding:2px 8px 2px 3px;font-size:12px;cursor:pointer;background:${asg.has(u.id) ? '#E8F0FB' : '#fff'}">
            <input type="checkbox" value="${u.id}" ${asg.has(u.id) ? 'checked' : ''} style="margin:0 2px 0 0" />${U.avatar(u, 20)}${OA.h(u.name)}</label>`).join('')}</div></div>`).join('');
        $('#asgChips').insertAdjacentElement('afterend', panel);
        panel.querySelectorAll('input[type=checkbox]').forEach((c) => c.addEventListener('change', () => {
          if (c.checked) asg.add(c.value); else asg.delete(c.value);
          c.parentElement.style.background = c.checked ? '#E8F0FB' : '#fff';
          refreshChips();
        }));
      });

      // 星级
      mask.querySelectorAll('.stars i').forEach((star) => {
        star.addEventListener('click', () => {
          if (readOnly) return;
          st = Number(star.dataset.v);
          mask.querySelectorAll('.stars i').forEach((s) => s.classList.toggle('on', Number(s.dataset.v) <= st));
          $('#starTxt').textContent = st + ' 星';
        });
      });
      if (readOnly) mask.querySelectorAll('.stars i').forEach((s) => s.style.cursor = 'default');

      // 进度滑条
      const pr = $('#tProg');
      if (pr) pr.addEventListener('input', () => {
        $('#progTxt').textContent = pr.value + '%';
        if (Number(pr.value) === 100 && $('#tStatus').value !== 'done') {
          $('#tStatus').value = 'done';
          OA.toast('进度已满，已自动切到「已完成」，保存后生效');
        }
      });

      // 定位
      if ($('#locPick')) $('#locPick').addEventListener('click', () => {
        if (!navigator.geolocation) return OA.toast('浏览器不支持定位', 'err');
        navigator.geolocation.getCurrentPosition(async (pos) => {
          const { latitude: la, longitude: lo } = pos.coords;
          $('#tLoc').value = $('#tLoc').value || `中国（${la.toFixed(4)}, ${lo.toFixed(4)}）`;
          OA.toast('已填入坐标，可补充具体地名', 'ok');
        }, () => OA.toast('定位失败，请手动填写工作位置', 'err'), { timeout: 8000 });
      });

      // AI 解析
      if ($('#aiParse')) $('#aiParse').addEventListener('click', async () => {
        const text = $('#aiText').value.trim();
        if (text.length < 4) return OA.toast('请说说要做什么', 'err');
        try {
          const r = await OA.api('POST', '/api/ai/parse', { text });
          const d = r.draft;
          if (d.title) $('#tTitle').value = d.title;
          if (d.start) $('#tStart').value = d.start;
          if (d.due) $('#tDue').value = d.due;
          if (d.location) $('#tLoc').value = d.location;
          if (d.taskLevel) $('#tLevel').value = d.taskLevel;
          if (d.projectId) $('#tProject').value = d.projectId;
          if (d.deptId) { if (deptSel) deptSel.setDept(d.deptId); else $('#tDeptD').value = d.deptId; }
          if (d.stars) { st = d.stars; mask.querySelectorAll('.stars i').forEach((s) => s.classList.toggle('on', Number(s.dataset.v) <= st)); $('#starTxt').textContent = st + ' 星'; }
          if (d.assignees && d.assignees.length) { asg.clear(); d.assignees.forEach((x) => asg.add(x)); refreshChips(); }
          $('#aiOut').innerHTML = `<div class="ai-draft">
            <div>计划：<b>${OA.h(d.title || '—')}</b></div><div>时间：<b>${OA.h(d.start || '?')} → ${OA.h(d.due || '?')}</b></div>
            <div>等级：<b>${OA.h((U.LV[d.taskLevel] || U.LV.normal).t)}</b>｜星级 <b>${d.stars || 3}</b></div>
            <div>责任人：<b>${OA.h((d.assignees || []).map(U.userName).join('、') || '未识别')}</b></div>
            ${(d.warnings && d.warnings.length) ? `<div style="grid-column:1/-1;color:var(--warn)">提示：${OA.h(d.warnings.join('；'))}</div>` : ''}
            <div style="grid-column:1/-1;font-size:11.5px;color:var(--faint)">已填入下方表单，请核对后保存（AI 内容需人工确认）</div>
          </div>`;
        } catch (e) { OA.toast(e.message, 'err'); }
      });

      // 保存
      if ($('#tSave')) $('#tSave').addEventListener('click', async () => {
        const payload = {
          title: $('#tTitle').value.trim(), start: $('#tStart').value, due: $('#tDue').value,
          location: $('#tLoc').value.trim(), deptId: $('#tDeptD').value, projectId: $('#tProject').value || null,
          taskLevel: $('#tLevel').value, assignees: [...asg], status: $('#tStatus').value,
          progress: Number($('#tProg').value), stars: st, remark: $('#tRemark').value.trim(),
          milestone: $('#tMs') ? $('#tMs').checked : false,
          predIds: [...$('#tPred').selectedOptions].map((o) => o.value),
          reason: $('#tReason') ? $('#tReason').value.trim() : '',
        };
        const missing = [];
        if (!payload.title) missing.push('工作计划明细');
        if (!payload.assignees.length) missing.push('责任人');
        if (!payload.start) missing.push('开始日期');
        if (!payload.due) missing.push('计划结束日期');
        if (!payload.taskLevel) missing.push('任务等级');
        if (payload.start && payload.due && payload.start > payload.due) missing.push('结束日期不能早于开始日期');
        const err = $('#tErr');
        if (missing.length) {
          err.innerHTML = '还有必填项没完成：' + missing.map((x) => `<b style="color:var(--danger)">${OA.h(x)}</b>`).join('、');
          err.style.display = 'flex';
          return;
        }
        err.style.display = 'none';
        const btn = $('#tSave'); btn.disabled = true; btn.textContent = '保存中…';
        try {
          if (isNew) await OA.api('POST', '/api/tasks', payload);
          else {
            if ($('#tLock')) payload.locked = $('#tLock').checked;
            await OA.api('PATCH', '/api/tasks/' + base.id, payload);
          }
          OA.closeModal();
          OA.toast('已保存，责任人与相关人已收到通知', 'ok');
          await OA.reload('progress');
        } catch (e) {
          btn.disabled = false; btn.textContent = '保存';
          err.innerHTML = OA.h(e.message);
          err.style.display = 'flex';
        }
      });

      if ($('#tArchive')) $('#tArchive').addEventListener('click', async () => {
        if (!confirm(base.archived ? '恢复该任务？' : '归档后将从默认列表与甘特图隐藏，确认归档？')) return;
        try { await OA.api('PATCH', '/api/tasks/' + base.id, { archived: !base.archived }); OA.closeModal(); await OA.reload('progress'); OA.toast('已更新', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
      });
    }
  }
  window.openTask = openTask;
  OA.openTask = openTask;
})();



