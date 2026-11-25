/* ============ 项目推进：甘特图 + 看板 ============ */
(function () {
  const U = OA.util;
  const G = { tab: 'gantt', zoom: 'week', groupBy: 'project', collapsed: new Set(), project: '' };

  function visibleTasks() {
    const b = OA.S.boot;
    let list = b.tasks.filter((t) => !t.archived);
    if (G.project) list = list.filter((t) => t.projectId === G.project);
    return list;
  }
  function visibleDeps() {
    const b = OA.S.boot;
    return b.deps.filter((d) => b.tasks.some((t) => t.id === d.taskId && !t.archived) && b.tasks.some((t) => t.id === d.predId && !t.archived));
  }

  function projStats(p) {
    const list = OA.S.boot.tasks.filter((t) => t.projectId === p.id && !t.archived);
    const done = list.filter((t) => t.status === 'done').length;
    return { total: list.length, done, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
  }

  function ganttOpts() {
    const b = OA.S.boot;
    return {
      tasks: visibleTasks(),
      deps: visibleDeps(),
      projects: b.projects,
      users: b.users,
      depts: b.org.depts,
      today: b.today,
      zoom: G.zoom,
      groupBy: G.groupBy,
      collapsed: G.collapsed,
      onOpen: (id) => window.openTask(id),
      onToggleGroup: () => renderGantt(),
      onSchedule: async (t, range, refresh) => {
        let reason = '';
        if (b.me.level === 3) {
          reason = prompt(`修改「${t.title}」的工期，请填写说明（必填）`, '') || '';
          if (!reason.trim()) { refresh && refresh(); OA.toast('已取消：需填写改期说明', 'err'); return; }
        }
        try {
          await OA.api('PATCH', '/api/tasks/' + t.id, { start: range.start, due: range.due, reason });
          OA.toast('工期已更新并写入日志', 'ok');
          await OA.reload('projects');
        } catch (e) { OA.toast(e.message, 'err'); refresh && refresh(); }
      },
    };
  }

  function renderGantt() {
    const host = document.getElementById('ganttHost');
    if (!host) return;
    host.innerHTML = '';
    if (!visibleTasks().length) { host.innerHTML = '<div class="empty">当前范围没有任务，先到「工作进度表」登记</div>'; return; }
    const api = window.Gantt.mount(host, ganttOpts());
    host._g = api;
  }

  function kanbanHTML() {
    const cols = [['todo', '未开始'], ['doing', '进行中'], ['paused', '已暂停'], ['done', '已完成']];
    const list = visibleTasks();
    return `<div class="kanban">${cols.map(([st, name]) => {
      const items = list.filter((t) => t.status === st);
      return `<div class="kcol" data-col="${st}">
        <div class="kcol-head"><span class="tag ${U.STATUS[st].c}">${name}</span><span class="n">${items.length}</span></div>
        ${items.map((t) => {
          const lv = U.LV[t.taskLevel] || U.LV.normal;
          const p = U.project(t.projectId);
          const left = U.daysLeft(t.due);
          const late = st !== 'done' && left < 0;
          return `<div class="kcard" draggable="true" data-task="${OA.h(t.id)}">
            <div class="k-title">${t.milestone ? '◆ ' : ''}${OA.h(t.title)}</div>
            <div class="k-meta"><span class="lv ${lv.c}">${lv.t}</span>${p ? `<span>${OA.h(p.name.split('·')[0])}</span>` : ''}</div>
            <div class="k-meta" style="margin-top:5px"><span style="color:${late ? 'var(--danger)' : 'var(--muted)'}">${U.md(t.start)} → ${U.md(t.due)}</span>${late ? '　已逾期' : ''}</div>
            <div class="k-foot">
              <span class="bar" style="flex:1;height:5px;border-radius:3px;background:#E7EBF0;overflow:hidden;display:block"><i style="display:block;height:100%;width:${t.progress}%;background:var(--navy)"></i></span>
              <span style="font-size:11px;color:var(--muted)">${t.progress}%</span>
              ${(t.assignees || []).slice(0, 2).map((id) => U.avatar(U.user(id), 20)).join('')}
            </div>
          </div>`;
        }).join('') || '<div style="font-size:11.5px;color:var(--faint);padding:8px 4px">拖到这里</div>'}
      </div>`;
    }).join('')}</div>`;
  }

  OA.views.projects = function (root) {
    const b = OA.S.boot;
    const me = b.me;
    const isVisitor = !!me.isVisitor;
    const projects = b.projects;
    const list = visibleTasks();
    const selProj = G.project ? projects.find((p) => p.id === G.project) : null;
    const canAddSub = selProj && !isVisitor && (!!me.isTop || selProj.ownerId === me.id);

    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div class="seg">
          <button class="${G.tab === 'gantt' ? 'on' : ''}" data-tab="gantt">甘特图</button>
          <button class="${G.tab === 'kanban' ? 'on' : ''}" data-tab="kanban">看板</button>
        </div>
        <select class="select" id="fProject" style="height:32px;width:180px;font-size:12.5px">
          <option value="">全部项目</option>${projects.map((p) => `<option value="${p.id}" ${G.project === p.id ? 'selected' : ''}>${OA.h(p.name)}</option>`).join('')}
        </select>
        <div class="toolbar" style="margin-left:auto">
          ${G.tab === 'gantt' ? `
            <select class="select" id="fGroup" style="height:32px;font-size:12.5px">
              <option value="project" ${G.groupBy === 'project' ? 'selected' : ''}>按项目分组</option>
              <option value="dept" ${G.groupBy === 'dept' ? 'selected' : ''}>按部门分组</option>
              <option value="assignee" ${G.groupBy === 'assignee' ? 'selected' : ''}>按负责人分组</option>
              <option value="none" ${G.groupBy === 'none' ? 'selected' : ''}>不分组</option>
            </select>
            <div class="seg">${[['day', '日'], ['week', '周'], ['month', '月'], ['quarter', '季']].map(([z, n]) => `<button class="${G.zoom === z ? 'on' : ''}" data-zoom="${z}">${n}</button>`).join('')}</div>
            <button class="btn btn-sm" id="dlSvg">下载 SVG</button>
          ` : ''}
          <button class="btn btn-primary btn-sm" data-a="newtask" style="${isVisitor || b.me.level >= 3 ? 'display:none' : ''}">＋ 任务</button>
          ${canAddSub ? '<button class="btn btn-sm" data-a="subtask">＋ 事件子任务</button>' : ''}
          ${b.me.level <= 2 && !isVisitor && b.perms.includes('createProject') ? '<button class="btn btn-sm" data-a="newproj">＋ 事件/项目</button>' : ''}
        </div>
      </div>

      <div class="card"><div class="card-pad" style="display:flex;gap:12px;overflow:auto;padding-bottom:14px">
        ${projects.map((p) => {
          const s2 = projStats(p);
          const sg = (p.signups || []).find((x) => x.userId === me.id && ['pending', 'approved'].includes(x.status));
          const count = (p.signups || []).filter((x) => x.status === 'approved').length;
          const pending = (p.signups || []).filter((x) => x.status === 'pending').length;
          return `<div style="min-width:230px;flex:1;border:1px solid var(--line);border-radius:8px;padding:10px 12px;cursor:pointer" data-p="${p.id}" class="${G.project === p.id ? 'selp' : ''}">
            <div style="display:flex;align-items:center;gap:6px"><span style="width:8px;height:8px;border-radius:2px;background:${OA.h(p.color || '#004098')}"></span>
              <div style="font-size:12.5px;font-weight:600;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${OA.h(p.name)}</div>
              <span style="font-size:11px;color:var(--muted)">${s2.pct}%</span></div>
            <div style="font-size:11px;color:var(--faint);margin-top:3px">${p.groupId ? '项目组' : OA.h(U.deptName(p.deptId))}｜${U.md(p.start)} → ${U.md(p.due)}</div>
            <div style="font-size:11px;color:var(--muted);margin-top:4px">责任人 ${OA.h(U.userName(p.ownerId))}｜已报名 ${count} 人${pending ? `｜待审 ${pending}` : ''}</div>
            <div style="height:5px;border-radius:3px;background:#E7EBF0;margin-top:7px;overflow:hidden"><i style="display:block;height:100%;width:${s2.pct}%;background:${OA.h(p.color || '#004098')}"></i></div>
            ${isVisitor ? '' : `<div style="display:flex;gap:6px;margin-top:8px" data-signup-wrap="${OA.h(p.id)}">
              ${sg ? (sg.status === 'approved'
                ? `<span class="tag tag-done">已报名</span><button class="btn btn-ghost btn-sm" data-withdraw="${OA.h(p.id)}">退出报名</button>`
                : `<span class="tag tag-review">报名审批中</span>`)
                : `<button class="btn btn-sm" data-signup="${OA.h(p.id)}">报名参加</button>`}
            </div>`}
          </div>`;
        }).join('') || '<div class="empty">暂无事件/项目</div>'}
      </div></div>

      ${G.tab === 'gantt'
        ? `<div class="card"><div class="card-head"><div class="card-title">甘特图</div><span style="font-size:11.5px;color:var(--faint)">拖拽任务条改期｜点任务打开详情｜红线为今天</span></div>
             <div id="ganttHost" style="padding:4px 0;overflow:hidden"></div></div>`
        : `<div class="card"><div class="card-head"><div class="card-title">看板</div><span style="font-size:11.5px;color:var(--faint)">拖动卡片即可流转状态</span></div>
             <div class="card-pad">${kanbanHTML()}</div></div>`}
    </div>`;

    root.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => { G.tab = el.dataset.tab; OA.views.projects(root); }));
    root.querySelectorAll('[data-zoom]').forEach((el) => el.addEventListener('click', () => { G.zoom = el.dataset.zoom; OA.views.projects(root); }));
    root.querySelectorAll('[data-p]').forEach((el) => el.addEventListener('click', () => {
      G.project = G.project === el.dataset.p ? '' : el.dataset.p;
      OA.views.projects(root);
    }));
    root.querySelectorAll('[data-signup]').forEach((el) => el.addEventListener('click', (e) => {
      e.stopPropagation();
      signupModal(el.dataset.signup);
    }));
    root.querySelectorAll('[data-withdraw]').forEach((el) => el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const reason = prompt('退出报名需办公室审批，请填写原因', '个人安排冲突') || '';
      if (!reason.trim()) return OA.toast('已取消', 'err');
      try {
        await OA.api('POST', `/api/projects/${el.dataset.withdraw}/withdraw`, { reason: reason.trim() });
        OA.toast('退出申请已提交，等待办公室审批', 'ok');
        await OA.reload('projects');
      } catch (err) { OA.toast(err.message, 'err'); }
    }));
    const sel = root.querySelector('#fProject');
    if (sel) sel.addEventListener('change', () => { G.project = sel.value; OA.views.projects(root); });
    const fg = root.querySelector('#fGroup');
    if (fg) fg.addEventListener('change', () => { G.groupBy = fg.value; OA.views.projects(root); });
    root.querySelectorAll('[data-a="newtask"]').forEach((el) => el.addEventListener('click', () => window.openTask(null)));
    root.querySelectorAll('[data-a="subtask"]').forEach((el) => el.addEventListener('click', () => {
      const p = projects.find((x) => x.id === G.project);
      window.openTask(null, { projectId: p.id, deptId: p.deptId, start: b.today, asSubtask: true });
    }));
    root.querySelectorAll('[data-a="newproj"]').forEach((el) => el.addEventListener('click', newProject));

    if (G.tab === 'gantt') {
      renderGantt();
      const dl = root.querySelector('#dlSvg');
      if (dl) dl.addEventListener('click', () => {
        const g = document.getElementById('ganttHost')._g;
        if (!g) return;
        const svg = typeof g.svg === 'function' ? g.svg() : '';
        const text = typeof svg === 'string' ? svg : svg.svg;
        if (!text) return OA.toast('导出失败', 'err');
        const blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = `甘特图-${b.today}.svg`; a.click();
      });
    } else {
      // 看板拖拽
      root.querySelectorAll('.kcard').forEach((card) => {
        card.addEventListener('dragstart', (e) => { card.classList.add('dragging'); e.dataTransfer.setData('text/plain', card.dataset.task); });
        card.addEventListener('dragend', () => card.classList.remove('dragging'));
        card.addEventListener('click', () => window.openTask(card.dataset.task));
      });
      root.querySelectorAll('.kcol').forEach((col) => {
        col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
        col.addEventListener('dragleave', () => col.classList.remove('over'));
        col.addEventListener('drop', async (e) => {
          e.preventDefault(); col.classList.remove('over');
          const tid = e.dataTransfer.getData('text/plain');
          if (!tid) return;
          const t = OA.S.boot.tasks.find((x) => x.id === tid);
          if (!t || t.status === col.dataset.col) return;
          if (t.locked) return OA.toast('该任务已完成并锁定，需一级权限解锁', 'err');
          try {
            await OA.api('PATCH', '/api/tasks/' + tid, { status: col.dataset.col, progress: col.dataset.col === 'done' ? 100 : t.progress, reason: `看板流转：${U.STATUS[t.status].t} → ${U.STATUS[col.dataset.col].t}` });
            await OA.reload('projects');
            OA.toast('状态已更新', 'ok');
          } catch (err) { OA.toast(err.message, 'err'); OA.views.projects(root); }
        });
      });
    }
  };

  function signupModal(projectId) {
    const p = OA.S.boot.projects.find((x) => x.id === projectId);
    if (!p) return;
    OA.modal({
      title: `报名 · ${p.name}`,
      body: `<div class="tip" style="margin-bottom:12px">报名由事件责任人审批，并抄送其所属中心主任与办公室；所有审批同步抄送办公室与主席。通过后自动进入工作进度表。</div>
        <div class="form-grid">
          <div class="field"><label>报名角色</label><input class="input" id="sgRole" value="参与成员" /></div>
          <div class="field"><label>联系方式</label><input class="input" id="sgContact" placeholder="手机号 / 微信号" /></div>
          <div class="field" style="grid-column:1/-1"><label>备注 / 可承担的工作</label><textarea class="textarea" id="sgNote" placeholder="如：可负责现场收音与后期剪辑"></textarea></div>
        </div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="sgOk">提交报名</button>`,
      onMount(m) {
        m.querySelector('#sgOk').addEventListener('click', async () => {
          try {
            await OA.api('POST', `/api/projects/${projectId}/signup`, {
              role: m.querySelector('#sgRole').value.trim() || '参与成员',
              contact: m.querySelector('#sgContact').value.trim(),
              note: m.querySelector('#sgNote').value.trim(),
            });
            OA.closeModal();
            OA.toast('报名已提交，等待责任人审批', 'ok');
            await OA.reload('projects');
          } catch (e) { OA.toast(e.message, 'err'); }
        });
      },
    });
  }

  function newProject() {
    const b = OA.S.boot;
    const myCenter = b.me.centerId || ((b.org.depts.find((d) => d.id === b.me.deptId) || {}).centerId || null);
    const depts = b.org.depts.filter((d) => b.me.level === 1 || d.id === b.me.deptId || d.centerId === myCenter);
    const centers = b.org.centers.filter((c) => b.me.level === 1 || c.id === myCenter);
    OA.modal({
      title: '新建项目',
      body: `<div class="form-grid">
        <div class="field" style="grid-column:1/-1"><label>项目名称</label><input class="input" id="npName" placeholder="如：东垸薪筑·古村落影像志" /></div>
        ${OA.deptPair('npDept', { centers, depts, centerId: myCenter || '', deptId: b.me.deptId || (b.me.centerId ? ((b.org.depts.find((d) => d.centerId === b.me.centerId) || {}).id || '') : '') })}
        <div class="field"><label>负责人</label><select class="select" id="npOwner">${b.users.filter((u) => b.me.level === 1 || u.deptId === b.me.deptId || u.centerId === b.me.centerId).map((u) => `<option value="${u.id}">${OA.h(u.name)}（${OA.h(u.title)}）</option>`).join('')}</select></div>
        <div class="field"><label>开始</label><input class="input" type="date" id="npStart" value="${b.today}" /></div>
        <div class="field"><label>计划结束</label><input class="input" type="date" id="npDue" value="${b.today.slice(0, 4)}-12-31" /></div>
        <div class="field"><label>预算（元）</label><input class="input" type="number" id="npBudget" placeholder="0" /></div>
        <div class="field"><label>类型</label><select class="select" id="npType"><option value="shoot">拍摄制作</option><option value="connect">对外对接</option><option value="operate">融媒运营</option><option value="event">活动执行</option></select></div>
        <div class="field" style="grid-column:1/-1"><label>独立项目组（跨部门临时团队，可选）</label><select class="select" id="npGroup"><option value="">不归属项目组</option>${(b.org.groups || []).map((g) => `<option value="${OA.h(g.id)}">${OA.h(g.name)}</option>`).join('')}</select></div>
        <div class="field" style="grid-column:1/-1"><label>项目说明</label><textarea class="textarea" id="npDesc" placeholder="目标、交付物、协作方"></textarea></div>
      </div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="npOk">创建项目</button>`,
      onMount(m) {
        OA.bindDeptPair('npDept', { depts });
        m.querySelector('#npOk').addEventListener('click', async () => {
          const name = m.querySelector('#npName').value.trim();
          if (!name) return OA.toast('请填写项目名称', 'err');
          try {
            await OA.api('POST', '/api/projects', {
              name, deptId: m.querySelector('#npDeptD').value, ownerId: m.querySelector('#npOwner').value,
              start: m.querySelector('#npStart').value, due: m.querySelector('#npDue').value,
              budget: Number(m.querySelector('#npBudget').value) || 0, type: m.querySelector('#npType').value,
              groupId: m.querySelector('#npGroup').value || null,
              desc: m.querySelector('#npDesc').value.trim(),
            });
            OA.closeModal(); await OA.reload('projects'); OA.toast('项目已创建', 'ok');
          } catch (e) { OA.toast(e.message, 'err'); }
        });
      },
    });
  }
})();

