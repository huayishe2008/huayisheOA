/* ============ 工作台（分职级差异化） ============ */
(function () {
  const U = OA.util;

  function taskMini(t) {
    const lv = U.LV[t.taskLevel] || U.LV.normal;
    const st = U.STATUS[t.status] || U.STATUS.todo;
    const left = U.daysLeft(t.due);
    const overdue = t.status !== 'done' && left < 0;
    const chips = (t.assignees || []).slice(0, 3).map((id) => `<span class="chip">${U.avatar(U.user(id), 20)}${OA.h(U.userName(id))}</span>`).join('');
    return `<div class="appr" style="cursor:pointer" data-task="${OA.h(t.id)}">
      <div class="ap-main">
        <div class="ap-title">${OA.h(t.title)} <span class="lv ${lv.c}">${lv.t}</span> <span class="tag ${st.c}">${st.t}</span></div>
        <div class="ap-sub">${OA.h(U.deptName(t.deptId))}｜${U.md(t.start)} → ${U.md(t.due)}｜进度 ${t.progress}%${overdue ? `　<span style="color:var(--danger)">已逾期 ${-left} 天</span>` : left >= 0 && left <= 2 ? `　<span style="color:var(--warn)">剩 ${left} 天</span>` : ''}</div>
      </div>
      <div class="chips">${chips}</div>
    </div>`;
  }

  function kpi(label, val, foot, cls, unit) {
    return `<div class="kpi ${cls || ''}"><div class="k-label">${label}</div><div class="k-val">${val}${unit ? `<small>${unit}</small>` : ''}</div>${foot ? `<div class="k-foot">${foot}</div>` : ''}</div>`;
  }

  OA.views.dashboard = function (root) {
    const b = OA.S.boot;
    const s = b.stats;
    const me = b.me;
    const isAdmin = me.level === 1;
    const isVisitor = !!me.isVisitor;
    const myTasks = b.tasks.filter((t) => (t.assignees || []).includes(me.id) && t.status !== 'done');
    const greet = new Date().getHours() < 12 ? '上午好' : new Date().getHours() < 18 ? '下午好' : '晚上好';
    const pending = b.todoApprovals || [];

    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:flex-end;gap:12px;flex-wrap:wrap">
        <div>
          <div style="font-size:19px;font-weight:650;letter-spacing:-.01em">${greet}，${OA.h(me.name)}</div>
          <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${OA.h(me.title)}｜${OA.h(b.scope)}｜${isVisitor ? '访客只读' : U.LEVEL_NAME[me.level]}${pending.length && !isVisitor ? `｜<span style="color:var(--warn)">${pending.length} 项待你审批</span>` : ''}</div>
        </div>
        <div class="toolbar" style="margin-left:auto">
          ${isVisitor ? '' : `<button class="btn btn-primary" data-a="new">＋ 登记任务</button>
          <button class="btn" data-a="gantt">看甘特图</button>
          <button class="btn" data-a="appr">表单审批</button>`}
        </div>
      </div>

      <div class="kpis">
        ${kpi(isAdmin ? '全社任务' : '可见任务', s.total, `其中里程碑 ${b.tasks.filter((t) => t.milestone).length} 个`)}
        ${kpi('进行中', s.doing, `未开始 ${s.todo}｜已暂停 ${s.paused}`)}
        ${kpi('已完成', s.done, `完成率 ${s.completion}%`, 'good')}
        ${kpi('已逾期', s.overdue, s.overdue ? '需尽快跟进' : '暂无逾期', s.overdue ? 'bad' : '')}
        ${kpi('一级响应在办', s.l1, '全社级重大事项', s.l1 ? 'warn' : '')}
        ${kpi('待我审批', pending.length, '一级/二级审批权限', pending.length ? 'warn' : '')}
        ${isAdmin ? kpi('项目 / 经费', s.projects, `预算 ${(s.budget / 10000).toFixed(1)} 万｜已用 ${(s.spent / 10000).toFixed(1)} 万`) : ''}
      </div>

      <div class="grid2">
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card">
            <div class="card-head"><div class="card-title">${isVisitor ? '公开项目' : '各中心推进情况'}</div><button class="btn btn-ghost btn-sm" data-a="gantt">全部项目 →</button></div>
            <div class="card-pad">
              ${!isVisitor ? (s.byCenter.length ? s.byCenter.map((c) => `<div style="margin-bottom:12px">
                <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px"><span>${OA.h(c.name)}</span><span style="color:var(--muted)">${c.done}/${c.total}　${c.pct}%</span></div>
                <div class="bar" style="height:8px;border-radius:4px;background:#E7EBF0;overflow:hidden"><i style="display:block;height:100%;width:${c.pct}%;background:var(--navy)"></i></div>
              </div>`).join('') : '<div class="empty">暂无任务</div>') : b.projects.map((p) => `<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line-soft)">
                <span style="width:8px;height:8px;border-radius:2px;background:${OA.h(p.color || '#004098')}"></span>
                <div style="flex:1;min-width:0"><div style="font-size:12.5px;font-weight:600">${OA.h(p.name)}</div><div style="font-size:11.5px;color:var(--muted)">${U.md(p.start)} → ${U.md(p.due)}｜${OA.h(U.deptName(p.deptId))}</div></div>
                <span class="tag ${U.STATUS[p.status] ? U.STATUS[p.status].c : 'tag-doing'}">${p.status === 'done' ? '已完成' : '进行中'}</span>
              </div>`).join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div class="card-title">${isVisitor ? '工作任务' : '全社任务动态'}</div><span style="font-size:11.5px;color:var(--faint)">按截止时间</span></div>
            <div>${(() => {
              const list = b.tasks.filter((t) => t.status !== 'done').sort((x, y) => (x.due < y.due ? -1 : 1)).slice(0, 6);
              return list.length ? list.map(taskMini).join('') : '<div class="empty">暂无在办任务，点右上角登记一条</div>';
            })()}</div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card">
            <div class="card-head"><div class="card-title">完成率</div><span style="font-size:11.5px;color:var(--faint)">${b.tasks.length} 个任务</span></div>
            <div class="card-pad ring-wrap">
              <div class="ring" style="--p:${s.completion}"><b><div>${s.completion}<span>%</span></div></b></div>
              <div style="font-size:12px;color:var(--muted);line-height:1.9">
                已完成 <b style="color:var(--ok)">${s.done}</b>　进行中 <b style="color:var(--navy)">${s.doing}</b><br />
                未开始 <b>${s.todo}</b>　已暂停 <b style="color:var(--warn)">${s.paused}</b><br />
                逾期 <b style="color:var(--danger)">${s.overdue}</b>　一级响应 <b style="color:var(--danger)">${s.l1}</b>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div class="card-title">提醒与待办</div><span class="tag tag-late" style="display:${(b.reminders || []).length ? 'inline-flex' : 'none'}">${(b.reminders || []).length}</span></div>
            <div>
              ${(b.reminders || []).slice(0, 5).map((r) => `<div class="appr" style="padding:10px 14px;cursor:pointer" data-task="${OA.h(r.taskId)}">
                <div class="ap-main"><div class="ap-title" style="font-size:12.5px">${OA.h(r.title)}</div>
                <div class="ap-sub" style="color:${r.kind === 'overdue' ? 'var(--danger)' : 'var(--warn)'}">${r.kind === 'overdue' ? '已逾期' : '即将到期'}｜${OA.h(r.text)}</div></div>
                <span class="lv ${(U.LV[r.level] || U.LV.normal).c}">${(U.LV[r.level] || U.LV.normal).t}</span>
              </div>`).join('')}
              ${pending.slice(0, 4).map((a) => `<div class="appr" style="padding:10px 14px;cursor:pointer" data-appr="${OA.h(a.id)}">
                <div class="ap-main"><div class="ap-title" style="font-size:12.5px">待审批：${OA.h(a.title)}</div>
                <div class="ap-sub">${OA.h(U.userName(a.applicantId))}｜${OA.h(U.deptName(a.deptId))}｜${a.amount ? '¥' + a.amount : ''}</div></div>
                <span class="tag tag-review">待处理</span>
              </div>`).join('')}
              ${(!(b.reminders || []).length && !pending.length) ? '<div class="empty">一切正常，没有到期提醒与待审批</div>' : ''}
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div class="card-title">${isAdmin ? '成员任务负载' : '部门通知'}</div></div>
            <div class="card-pad" style="padding-bottom:10px">
              ${isAdmin
                ? (s.members || []).map((m) => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0">
                    ${U.avatar(U.user(m.id), 22)}<span style="font-size:12.5px;flex:1">${OA.h(m.name)}</span>
                    <span style="font-size:11.5px;color:var(--muted)">在办 ${m.count}</span>
                    <span class="bar" style="width:64px;height:6px;border-radius:3px;background:#E7EBF0;overflow:hidden;display:inline-block"><i style="display:block;height:100%;width:${Math.min(100, m.count * 20)}%;background:var(--navy)"></i></span>
                  </div>`).join('')
                : (b.notices || []).slice(0, 4).map((n) => `<div style="padding:7px 0;border-bottom:1px solid var(--line-soft);cursor:pointer" data-notice="${OA.h(n.id)}">
                    <div style="font-size:12.5px;font-weight:600">${n.pinned ? '📌 ' : ''}${OA.h(n.title)}</div>
                    <div style="font-size:11.5px;color:var(--faint);margin-top:2px">${OA.h(U.userName(n.fromId))}｜${U.fmtTime(n.at)}</div>
                  </div>`).join('') || '<div class="empty">暂无通知</div>'}
            </div>
          </div>
        </div>
      </div>

      ${(!isVisitor && b.weeklyReport) ? `<div class="card" style="margin-top:16px">
        <div class="card-head">
          <div class="card-title">社团周报 · ${OA.h(b.weeklyReport.period)}</div>
          <span style="font-size:11.5px;color:var(--faint)">AI 汇总全部职能部门 · ${U.fmtTime(b.weeklyReport.generatedAt)}</span>
        </div>
        <div class="card-pad">
          <div style="font-size:12.5px;color:var(--muted);line-height:1.9;margin-bottom:12px">${OA.h(b.weeklyReport.intro)}</div>
          <div class="table-wrap"><table class="table">
            <thead><tr><th>中心 / 板块</th><th class="num">任务</th><th class="num">完成</th><th class="num">完成率</th><th>本周说明</th></tr></thead>
            <tbody>${(b.weeklyReport.centers || []).map((c) => `<tr><td><b>${OA.h(c.name)}</b></td><td class="num">${c.total}</td><td class="num">${c.done}</td><td class="num">${c.pct}%</td><td>${OA.h(c.note)}</td></tr>`).join('')}</tbody>
          </table></div>
          <div class="grid2" style="margin-top:12px">
            <div><div style="font-size:12px;color:var(--faint);margin-bottom:4px">风险与提示</div>${(b.weeklyReport.risks || []).map((r) => `<div style="font-size:12px;color:var(--muted);line-height:1.8">· ${OA.h(r)}</div>`).join('')}</div>
            <div><div style="font-size:12px;color:var(--faint);margin-bottom:4px">下周重点</div>${(b.weeklyReport.next || []).map((r) => `<div style="font-size:12px;color:var(--muted);line-height:1.8">· ${OA.h(r)}</div>`).join('')}</div>
          </div>
          <div style="font-size:11px;color:var(--faint);margin-top:10px">${OA.h(b.weeklyReport.signature || '')}</div>
        </div>
      </div>` : ''}

      ${(() => {
        if (isVisitor) return '';
        const fin = (b.notices || []).filter((n) => n.section === 'finance').slice(0, 3);
        return fin.length ? `<div class="card" style="margin-top:16px">
          <div class="card-head"><div class="card-title">财务公开</div><button class="btn btn-ghost btn-sm" data-a="finance">查看全部 →</button></div>
          <div class="card-pad" style="padding-top:4px;padding-bottom:6px">${fin.map((n) => `<div style="display:flex;gap:10px;padding:8px 0;border-bottom:1px solid var(--line-soft);cursor:pointer" data-notice="${OA.h(n.id)}"><div style="flex:1;min-width:0"><div style="font-size:12.5px;font-weight:600">${OA.h(n.title)}</div><div style="font-size:11.5px;color:var(--faint);margin-top:2px">${U.fmtTime(n.at)}</div></div><span class="tag tag-done">已公开</span></div>`).join('')}</div>
        </div>` : '';
      })()}
    </div>`;

    root.querySelectorAll('[data-a="new"]').forEach((el) => el.addEventListener('click', () => window.openTask && window.openTask(null, 'dashboard')));
    root.querySelectorAll('[data-a="gantt"]').forEach((el) => el.addEventListener('click', () => OA.render('projects')));
    root.querySelectorAll('[data-a="appr"]').forEach((el) => el.addEventListener('click', () => OA.render('approvals')));
    root.querySelectorAll('[data-a="finance"]').forEach((el) => el.addEventListener('click', () => OA.render('notices')));
    root.querySelectorAll('[data-task]').forEach((el) => el.addEventListener('click', () => window.openTask && window.openTask(el.dataset.task)));
    root.querySelectorAll('[data-appr]').forEach((el) => el.addEventListener('click', () => OA.render('approvals')));
    root.querySelectorAll('[data-notice]').forEach((el) => el.addEventListener('click', () => OA.render('notices')));
  };
})();
