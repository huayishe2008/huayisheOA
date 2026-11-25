/* ============ 审批 / 通知 / 资料库 / 成员 / 日志 / 后台 ============ */
(function () {
  const U = OA.util;
  let NOTICE_DEPT = '';
  const FORMS = {
    leave: { n: '请假申请', f: ['请假类型', '起止时间', '事由'] },
    expense: { n: '经费报销', f: ['报销事由', '金额明细', '有无发票'] },
    payment: { n: '用款申请', f: ['用款用途', '收款方', '预计支出'] },
    equipment: { n: '设备申请', f: ['设备名称', '设备内容', '责任人', '活动', '日期', '地点'] },
    signup: { n: '报名申请', f: ['活动', '报名角色', '联系方式', '备注'] },
    other: { n: '其他申请', f: ['申请事项', '具体内容', '期望完成时间', '备注'] },
    dept_change: { n: '部门变更', f: ['目标中心', '目标部门', '变更理由'] },
  };
  const ASTATUS = { pending: ['待审批', 'tag-review'], approved: ['已通过', 'tag-done'], rejected: ['已驳回', 'tag-late'] };
  const ASTEP = { owner: '事件责任人', office: '办公室', chair: '主席', center: '中心主任', finance: '财务联签' };

  function inScope(centerId, deptId) {
    const me = OA.S.boot.me;
    if (me.level === 1) return true;
    const myCenter = me.centerId || ((OA.S.boot.org.depts.find((d) => d.id === me.deptId) || {}).centerId || null);
    if (me.level === 2) return centerId === myCenter || (deptId && ((OA.S.boot.org.depts.find((d) => d.id === deptId) || {}).centerId || null) === myCenter);
    return deptId === me.deptId;
  }
  function curStep(a) {
    const i = a.steps.findIndex((s) => s.status === 'pending');
    return i < 0 ? null : { i, ...a.steps[i] };
  }
  function canApprove(a) {
    if (!a || a.status !== 'pending' || a.applicantId === OA.S.boot.me.id) return false;
    return (OA.S.boot.todoApprovals || []).some((x) => x.id === a.id);
  }
  function stepHtml(a) {
    return `<div style="display:flex;gap:4px;align-items:center">${a.steps.map((s) => `<span title="${OA.h(USTEP(s))}" style="width:16px;height:5px;border-radius:3px;background:${s.status === 'approved' ? 'var(--ok)' : s.status === 'rejected' ? 'var(--danger)' : '#D5DAE1'}"></span>`).join('')}
      <span style="font-size:11px;color:var(--faint);margin-left:2px">${a.steps.filter((s) => s.status === 'approved').length}/${a.steps.length}</span></div>`;
  }
  function USTEP(s) { return `${ASTEP[s.role] || '审批'}·${U.userName(s.byId)}`; }
  function curStepName(a) {
    const s = (a.steps || []).find((x) => x.status === 'pending');
    return s ? USTEP(s) : '—';
  }

  /* ---------------- 审批 ---------------- */
  OA.views.approvals = function (root) {
    const b = OA.S.boot;
    const mine = b.myApprovals || [];
    const todo = (b.todoApprovals || []).filter(canApprove);

    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:13px;color:var(--muted)">请假 / 报销 / 用款 / 设备 / 报名 / 其他 / 部门变更，全程留痕；财务与用款须五方联签</div>
        <div class="toolbar" style="margin-left:auto">
          <button class="btn btn-primary" data-a="new">＋ 发起申请</button>
          <button class="btn" data-a="csv">导出台账</button>
        </div>
      </div>

      ${todo.length ? `<div class="card">
        <div class="card-head"><div class="card-title">待我审批 <span class="tag tag-review">${todo.length}</span></div></div>
        ${todo.map((a) => `<div class="appr">
          <div style="width:4px;height:34px;border-radius:2px;background:var(--warn);flex:none"></div>
          <div class="ap-main">
            <div class="ap-title">${OA.h(a.title)} <span class="tag tag-review">待审批</span>${stepHtml(a)}</div>
            <div class="ap-sub">${OA.h(FORMS[a.type] ? FORMS[a.type].n : a.type)}｜${OA.h(U.userName(a.applicantId))}｜${OA.h(U.deptName(a.deptId))}${a.amount ? '｜¥' + a.amount : ''}｜${U.fmtTime(a.createdAt)}</div>
          </div>
          <div class="ap-act">
            <button class="btn btn-sm" data-view="${a.id}">详情</button>
            <button class="btn btn-sm btn-primary" data-ok="${a.id}">通过</button>
            <button class="btn btn-sm btn-danger" data-no="${a.id}">驳回</button>
          </div>
        </div>`).join('')}
      </div>` : ''}

      <div class="card">
        <div class="card-head"><div class="card-title">我的申请</div><span style="font-size:11.5px;color:var(--faint)">共 ${mine.length} 条</span></div>
        ${mine.length ? mine.map((a) => {
          const st = ASTATUS[a.status] || ASTATUS.pending;
          const c = curStep(a);
          return `<div class="appr">
            <div class="ap-main">
              <div class="ap-title">${OA.h(a.title)} <span class="tag ${st[1]}">${st[0]}</span></div>
              <div class="ap-sub">${OA.h(FORMS[a.type] ? FORMS[a.type].n : a.type)}${a.amount ? '｜¥' + a.amount : ''}｜${U.fmtTime(a.createdAt)}｜当前节点：${a.status === 'pending' ? OA.h(curStepName(a)) : '—'}</div>
            </div>
            <div class="ap-act">
              <button class="btn btn-sm" data-view="${a.id}">详情</button>
              ${a.status === 'pending' ? `<button class="btn btn-sm" data-urge="${a.id}">催办</button>` : ''}
              ${a.status === 'rejected' ? `<button class="btn btn-sm" data-resub="${a.id}">重新提交</button>` : ''}
            </div>
          </div>`;
        }).join('') : '<div class="empty">还没有发起过申请</div>'}
      </div>

      <div class="card"><div class="card-pad">
        <div class="card-title" style="margin-bottom:8px">审批路径说明</div>
        <div style="font-size:12px;color:var(--muted);line-height:1.9">
          请假：办公室主任审批。报销 / 用款：主席 → 办公室主任 → 各中心主任（五位）全部通过后，自动归入「通知公告 · 财务公开」。设备申请：归属中心主任审批。<br />
          报名：事件责任人审批；退出报名：办公室审批。部门变更：办公室审批。所有审批节点均抄送办公室与主席（仅通知，不参与审批），驳回必填原因，可修改后重新提交，全程写入修改日志。
        </div>
      </div></div>
    </div>`;

    root.querySelectorAll('[data-a="new"]').forEach((el) => el.addEventListener('click', newForm));
    root.querySelectorAll('[data-a="csv"]').forEach((el) => el.addEventListener('click', async () => {
      try { const res = await OA.api('GET', '/api/export/approvals.csv'); downloadBlob(await res.blob(), '审批台账.csv'); } catch (e) { OA.toast(e.message, 'err'); }
    }));
    root.querySelectorAll('[data-view]').forEach((el) => el.addEventListener('click', () => viewForm(el.dataset.view)));
    root.querySelectorAll('[data-ok]').forEach((el) => el.addEventListener('click', () => decide(el.dataset.ok, 'approve')));
    root.querySelectorAll('[data-no]').forEach((el) => el.addEventListener('click', () => decide(el.dataset.no, 'reject')));
    root.querySelectorAll('[data-urge]').forEach((el) => el.addEventListener('click', async () => {
      try { await OA.api('POST', `/api/approvals/${el.dataset.urge}/urge`); OA.toast('已催办，审批人收到提醒', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
    }));
    root.querySelectorAll('[data-resub]').forEach((el) => el.addEventListener('click', async () => {
      const note = prompt('重新提交说明（可留空）', '') || '';
      try { await OA.api('POST', `/api/approvals/${el.dataset.resub}/resubmit`, { note }); await OA.reload('approvals'); OA.toast('已重新提交', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
    }));
  };

  function newForm() {
    let type = 'leave';
    const me = OA.S.boot.me;
    const fieldsHtml = () => {
      if (type === 'dept_change') {
        return `<div class="field" style="grid-column:1/-1"><label>现部门</label><input class="input" id="apNowDept" value="${OA.h(U.deptName(me.deptId) || '—')}" disabled /></div>
          ${OA.deptPair('chgDept', { centerId: me.centerId || '', deptId: '' })}
          <div class="field" style="grid-column:1/-1"><label>申请理由</label><textarea class="textarea" id="apReason" placeholder="说明希望调整的部门与原因"></textarea></div>`;
      }
      return FORMS[type].f.map((f) => `<div class="field"><label>${OA.h(f)}</label><input class="input" data-f="${OA.h(f)}" placeholder="请填写${OA.h(f)}" /></div>`).join('')
        + (['expense', 'payment', 'equipment'].includes(type) ? `<div class="field"><label>金额（元）</label><input class="input" type="number" id="apAmount" placeholder="0" /></div>` : '');
    };

    const m = OA.modal({
      title: '发起申请',
      wide: true,
      body: `<div class="form-types" id="formTypes">${Object.entries(FORMS).map(([k, v]) => `<div class="ft${k === type ? ' on' : ''}" data-t="${k}">${v.n}</div>`).join('')}</div>
        <div class="form-grid" id="apFields" style="margin-top:14px">${fieldsHtml()}</div>
        <div class="field" style="margin-top:14px"><label>标题（可选）</label><input class="input" id="apTitle" placeholder="默认用表单类型 + 姓名" /></div>
        <div id="apErr" class="tip bad" style="display:none;margin-top:10px"></div>
        <div class="tip" style="margin-top:12px">提交后按类型与金额自动配置审批路径，全程留痕；被驳回可修改后重新提交。</div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="apOk">提交申请</button>`,
      onMount(mask) {
        mask.querySelectorAll('[data-t]').forEach((t) => t.addEventListener('click', () => {
          type = t.dataset.t;
          mask.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === t));
          mask.querySelector('#apFields').innerHTML = fieldsHtml();
          if (type === 'dept_change') OA.bindDeptPair('chgDept');
        }));
        mask.querySelector('#apOk').addEventListener('click', async () => {
          const fields = {};
          let deptId = null;
          if (type === 'dept_change') {
            deptId = (mask.querySelector('#chgDeptD') || {}).value || '';
            const centerId = (mask.querySelector('#chgDeptC') || {}).value || '';
            const reason = (mask.querySelector('#apReason') || {}).value.trim();
            if (!deptId) { const err = mask.querySelector('#apErr'); err.textContent = '请选择申请中心与部门'; err.style.display = 'flex'; return; }
            if (!reason) { const err = mask.querySelector('#apErr'); err.textContent = '请填写申请理由'; err.style.display = 'flex'; return; }
            fields['现部门'] = U.deptName(me.deptId) || '—';
            fields['目标中心'] = U.centerName(centerId) || '办公室（直属）';
            fields['目标部门'] = U.deptName(deptId);
            fields['变更理由'] = reason;
          } else {
            mask.querySelectorAll('[data-f]').forEach((i) => { fields[i.dataset.f] = i.value.trim(); });
          }
          const missing = type === 'dept_change' ? [] : FORMS[type].f.filter((f) => !fields[f]);
          const err = mask.querySelector('#apErr');
          if (missing.length) { err.innerHTML = '请填写：' + missing.map(OA.h).join('、'); err.style.display = 'flex'; return; }
          try {
            await OA.api('POST', '/api/approvals', {
              type, fields, deptId: deptId || undefined, targetDeptId: deptId || undefined,
              amount: Number((mask.querySelector('#apAmount') || {}).value) || 0,
              title: mask.querySelector('#apTitle').value.trim(),
            });
            OA.closeModal(); await OA.reload('approvals'); OA.toast(type === 'dept_change' ? '部门变更申请已提交办公室' : '已提交，等待审批', 'ok');
          } catch (e) { err.textContent = e.message; err.style.display = 'flex'; }
        });
      },
    });
  }

  function viewForm(id) {
    const a = OA.S.boot.approvals.find((x) => x.id === id) || (OA.S.boot.myApprovals || []).find((x) => x.id === id);
    if (!a) return OA.toast('找不到该审批单', 'err');
    const st = ASTATUS[a.status] || ASTATUS.pending;
    OA.modal({
      title: `审批详情 · ${a.id}`,
      body: `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
          <b style="font-size:14px">${OA.h(a.title)}</b><span class="tag ${st[1]}">${st[0]}</span>
        </div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:12px">${OA.h(FORMS[a.type] ? FORMS[a.type].n : (a.type === 'signup_withdraw' ? '退出报名' : a.type))}｜申请人 ${OA.h(U.userName(a.applicantId))}｜${OA.h(U.deptName(a.deptId))}｜提交 ${U.fmtTime(a.createdAt)}</div>
        <div class="card" style="box-shadow:none"><div class="card-pad" style="display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;font-size:12.5px">
          ${Object.entries(a.fields).map(([k, v]) => `<div><span style="color:var(--faint)">${OA.h(k)}</span><div style="margin-top:2px">${OA.h(v)}</div></div>`).join('')}
          ${a.amount ? `<div><span style="color:var(--faint)">金额</span><div style="margin-top:2px">¥${a.amount}</div></div>` : ''}
        </div></div>
        <div style="margin-top:12px;font-size:13px;font-weight:600">流转记录</div>
        <ul class="trail">${(a.trail || []).map((t) => `<li class="${t.action === 'approve' ? 'ok' : t.action === 'reject' ? 'no' : ''}">
          <b style="color:var(--ink-2)">${OA.h(U.userName(t.byId))}</b> ${OA.h(({ submit: '提交', approve: '通过', reject: '驳回', resubmit: '重新提交' })[t.action] || t.action)}${t.note ? '：' + OA.h(t.note) : ''}
          <div style="font-size:11px;color:var(--faint)">${U.fmtTime(t.at)}</div></li>`).join('')}</ul>
        ${canApprove(a) ? `<div class="tip" style="margin-top:10px">该申请当前节点需要你处理。</div>` : ''}`,
      footer: `${canApprove(a) ? `<button class="btn btn-danger" data-no>驳回</button><button class="btn btn-primary" data-ok>通过</button>` : '<button class="btn" data-close>关闭</button>'}`,
      onMount(mask) {
        const okb = mask.querySelector('[data-ok]');
        if (okb) okb.addEventListener('click', () => { OA.closeModal(); decide(a.id, 'approve'); });
        const nb = mask.querySelector('[data-no]');
        if (nb) nb.addEventListener('click', () => { OA.closeModal(); decide(a.id, 'reject'); });
      },
    });
  }

  function decide(id, action) {
    const a = OA.S.boot.approvals.find((x) => x.id === id) || (OA.S.boot.todoApprovals || []).find((x) => x.id === id);
    OA.modal({
      title: action === 'approve' ? '通过审批' : '驳回申请',
      body: `<div style="font-size:12.5px;color:var(--muted);margin-bottom:10px">${OA.h((a && a.title) || '')}${a && a.amount ? '｜¥' + a.amount : ''}</div>
        <div class="field"><label>${action === 'approve' ? '审批意见（可留空）' : '驳回原因（必填）'}</label><textarea class="textarea" id="decNote" placeholder="${action === 'approve' ? '同意，请按计划执行' : '说明问题与需补充的材料'}"></textarea></div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn ${action === 'approve' ? 'btn-primary' : 'btn-danger'}" id="decOk">确认${action === 'approve' ? '通过' : '驳回'}</button>`,
      onMount(mask) {
        mask.querySelector('#decOk').addEventListener('click', async () => {
          const note = mask.querySelector('#decNote').value.trim();
          if (action === 'reject' && !note) return OA.toast('驳回必须填写原因', 'err');
          try {
            await OA.api('POST', `/api/approvals/${id}/decide`, { action, note });
            OA.closeModal(); await OA.reload('approvals'); OA.toast(action === 'approve' ? '已通过' : '已驳回', 'ok');
          } catch (e) { OA.toast(e.message, 'err'); }
        });
      },
    });
  }

  /* ---------------- 通知 ---------------- */
  function noticeHtml(body) {
    return String(body || '').split('\n').map((line) => {
      const t = line.trim();
      if (!t) return '<div style="height:6px"></div>';
      if (t.startsWith('### ')) return `<div style="font-size:13px;font-weight:650;margin:10px 0 4px">${OA.h(t.slice(4))}</div>`;
      if (t.startsWith('## ')) return `<div style="font-size:14px;font-weight:700;margin:12px 0 5px;color:var(--navy)">${OA.h(t.slice(3))}</div>`;
      if (t.startsWith('# ')) return `<div style="font-size:16px;font-weight:750;margin:14px 0 6px">${OA.h(t.slice(2))}</div>`;
      if (t.startsWith('- ') || t.startsWith('· ')) return `<div style="padding-left:12px">· ${OA.h(t.slice(2))}</div>`;
      return `<div>${OA.h(t)}</div>`;
    }).join('');
  }
  OA.views.notices = function (root) {
    const b = OA.S.boot;
    const me = b.me;
    const isVisitor = !!me.isVisitor;
    const all = b.notices || [];
    const list = NOTICE_DEPT ? all.filter((n) => n.deptId === NOTICE_DEPT || n.scope === 'all') : all;
    const msgs = b.notifications || [];
    const scopes = { all: '全社', center: '中心', dept: '部门' };
    const canPublish = !isVisitor && (b.perms || []).includes('publishNotice');
    const canPin = me.level === 1;
    const finance = list.filter((n) => n.section === 'finance');
    const normal = list.filter((n) => n.section !== 'finance');

    const item = (n) => {
      const read = (n.reads || []).includes(me.id);
      const who = OA.S.boot.users.filter((u) => (n.reads || []).includes(u.id));
      return `<div class="notice-item" data-n="${n.id}">
        <div class="nt">${n.pinned ? '<span class="lv lv-L1" style="background:#E8F0FB;color:#004098">置顶</span>' : ''}${OA.h(n.title)}
          <span class="tag tag-todo" style="margin-left:auto">${scopes[n.scope]}${n.scope === 'center' ? '·' + OA.h(U.centerName(n.centerId)) : n.scope === 'dept' ? '·' + OA.h(U.deptName(n.deptId)) : ''}</span>
          ${!read ? '<span class="unread-dot"></span>' : ''}
        </div>
        <div class="nb" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${OA.h(String(n.body || '').replace(/^#+\s*/gm, ''))}</div>
        <div class="nm"><span>${OA.h(U.userName(n.fromId))}</span><span>${U.fmtTime(n.at)}</span>
          ${n.requireAck ? `<span style="margin-left:auto;color:${read ? 'var(--ok)' : 'var(--danger)'}">${read ? '已确认' : '待确认'}</span>` : ''}
          ${canPin ? `<span style="color:var(--navy);cursor:pointer;margin-left:${n.requireAck ? '10px' : 'auto'}" data-pin="${n.id}">${n.pinned ? '取消置顶' : '置顶'}</span>` : ''}
          ${me.level === 1 ? `<span style="color:var(--navy);cursor:pointer;margin-left:10px" data-reads="${n.id}">已读 ${who.length}</span>` : ''}
        </div>
      </div>`;
    };

    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:13px;color:var(--muted)">全社 / 中心 / 部门分级通知，可置顶、改范围、推站内消息；用「# / ## / ###」写多级标题</div>
        <div class="toolbar" style="margin-left:auto">
          <select class="select" id="nDeptFilter" style="height:32px;font-size:12.5px">${U.deptFilterOptions(NOTICE_DEPT)}</select>
          ${canPublish ? '<button class="btn btn-primary" data-a="pub">＋ 发布通知</button>' : ''}
        </div>
      </div>
      <div class="grid2">
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card">
            <div class="card-head"><div class="card-title">通知公告</div><span style="font-size:11.5px;color:var(--faint)">${list.length} 条</span></div>
            ${normal.length ? normal.map(item).join('') : '<div class="empty">暂无通知</div>'}
          </div>
          <div class="card">
            <div class="card-head"><div class="card-title">财务公开</div><span style="font-size:11.5px;color:var(--faint)">五方联签通过后自动归档，固定排在最后</span></div>
            ${finance.length ? finance.map(item).join('') : '<div class="empty">暂无财务公开</div>'}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card">
            <div class="card-head"><div class="card-title">我的消息</div><span style="font-size:11.5px;color:var(--faint)">${msgs.filter((m) => !m.read).length} 条未读</span></div>
            <div style="max-height:420px;overflow:auto">
              ${msgs.length ? msgs.slice(0, 20).map((m) => `<div class="notice-item" style="padding:10px 14px" data-msg="${m.id}" data-ref="${OA.h(m.refId || '')}">
                <div class="nt" style="font-size:12.5px">${!m.read ? '<span class="unread-dot"></span>' : ''}${OA.h(m.title)}</div>
                <div class="nb" style="font-size:12px">${OA.h(m.body)}</div>
                <div class="nm">${U.fmtTime(m.at)}</div>
              </div>`).join('') : '<div class="empty">暂无站内消息</div>'}
            </div>
          </div>
          <div class="tip">到期前 1 天自动提醒责任人；新建或改期会通知责任人；一级响应任务同步通知社长、办公室与中心主任；逾期自动升级提醒直接上级。</div>
        </div>
      </div>
    </div>`;

    root.querySelectorAll('[data-a="pub"]').forEach((el) => el.addEventListener('click', publishModal));
    const nf = root.querySelector('#nDeptFilter');
    if (nf) nf.addEventListener('change', () => { NOTICE_DEPT = nf.value; OA.views.notices(root); });
    root.querySelectorAll('[data-pin]').forEach((el) => el.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const n = list.find((x) => x.id === el.dataset.pin);
      try {
        await OA.api('PATCH', `/api/notices/${n.id}`, { pinned: !n.pinned });
        await OA.reload('notices');
        OA.toast(!n.pinned ? '已置顶' : '已取消置顶', 'ok');
      } catch (e) { OA.toast(e.message, 'err'); }
    }));
    root.querySelectorAll('[data-n]').forEach((el) => el.addEventListener('click', async (ev) => {
      if (ev.target.closest('[data-reads]')) return;
      const n = list.find((x) => x.id === el.dataset.n);
      if (!n) return;
      try { if (!(n.reads || []).includes(me.id)) await OA.api('POST', `/api/notices/${n.id}/read`); } catch {}
      OA.modal({
        title: n.title,
        body: `<div style="font-size:12px;color:var(--muted);margin-bottom:10px">${OA.h(U.userName(n.fromId))}｜${U.fmtTime(n.at)}｜${scopes[n.scope]}通知${n.requireAck ? '｜需要确认' : ''}</div>
          <div style="font-size:13px;line-height:1.9">${noticeHtml(n.body)}</div>
          ${n.requireAck ? '<div class="tip ok" style="margin-top:12px">你已阅读并确认该通知，记录已留痕。</div>' : ''}
          ${me.level === 1 ? `<div style="margin-top:12px;font-size:12px;color:var(--muted)">已读 ${(n.reads || []).length} 人：${OA.h(OA.S.boot.users.filter((u) => (n.reads || []).includes(u.id)).map((u) => u.name).join('、') || '暂无人')}</div>` : ''}`,
        footer: `${canPublish ? `<button class="btn" data-n-manage>改范围 / 推送</button>` : ''}<button class="btn btn-primary" data-close>知道了</button>`,
        onMount(m2) {
          const mb = m2.querySelector('[data-n-manage]');
          if (mb) mb.addEventListener('click', () => { OA.closeModal(); manageNotice(n); });
        },
      });
      await OA.reload('notices');
    }));
    root.querySelectorAll('[data-reads]').forEach((el) => el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const n = list.find((x) => x.id === el.dataset.reads);
      const all = OA.S.boot.users;
      OA.modal({
        title: '阅读回执',
        body: `<div style="font-size:12.5px;line-height:2"><b>已读 ${(n.reads || []).length} / ${all.length}</b><br />${all.map((u) => `<span class="chip" style="margin:3px">${U.avatar(u, 20)}${OA.h(u.name)}${(n.reads || []).includes(u.id) ? '' : '（未读）'}</span>`).join('')}</div>`,
        footer: `<button class="btn" data-close>关闭</button>`,
      });
    }));
    root.querySelectorAll('[data-msg]').forEach((el) => el.addEventListener('click', async () => {
      try { await OA.api('POST', `/api/notifications/${el.dataset.msg}/read`); } catch {}
      if (el.dataset.ref && OA.S.boot.tasks.some((t) => t.id === el.dataset.ref)) window.openTask(el.dataset.ref);
      else if (el.dataset.ref && OA.S.boot.approvals.some((a) => a.id === el.dataset.ref)) OA.render('approvals');
      await OA.reload('notices');
    }));
  };

  function manageNotice(n) {
    const b = OA.S.boot;
    const scopes = [['all', '全社通知'], ['center', '中心通知'], ['dept', '部门通知']];
    OA.modal({
      title: '通知发放范围与推送',
      body: `<div style="display:flex;flex-direction:column;gap:12px">
        <div class="field"><label>发放范围</label><select class="select" id="mnScope">${scopes.map(([v, t]) => `<option value="${v}" ${n.scope === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        ${OA.deptPair('mnAud', { centerId: n.centerId || '', deptId: n.deptId || '', allowOffice: true })}
        <div class="field"><label>仅推送给指定成员（可选，多选）</label>
          <div style="max-height:150px;overflow:auto;border:1px solid var(--line);border-radius:6px;padding:8px;display:flex;flex-wrap:wrap;gap:8px">
            ${b.users.filter((u) => !u.isVisitor).map((u) => `<label style="font-size:12px;display:flex;gap:4px;align-items:center"><input type="checkbox" class="mnUser" value="${u.id}" /> ${OA.h(u.name)}</label>`).join('')}
          </div>
        </div>
        <div class="tip">修改范围后，系统会给新增范围内成员发站内消息；勾选指定成员可额外提醒。</div>
      </div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="mnOk">保存并推送</button>`,
      onMount(m) {
        OA.bindDeptPair('mnAud');
        m.querySelector('#mnOk').addEventListener('click', async () => {
          const scope = m.querySelector('#mnScope').value;
          const pushUsers = [...m.querySelectorAll('.mnUser:checked')].map((x) => x.value);
          try {
            await OA.api('PATCH', `/api/notices/${n.id}`, {
              scope, centerId: m.querySelector('#mnAudC').value === 'DIRECT' ? null : m.querySelector('#mnAudC').value,
              deptId: m.querySelector('#mnAudD').value, pushUsers,
            });
            OA.closeModal(); await OA.reload('notices'); OA.toast('范围已保存，站内消息已推送', 'ok');
          } catch (e) { OA.toast(e.message, 'err'); }
        });
      },
    });
  }

  function publishModal() {
    const b = OA.S.boot;
    const lvl = b.me.level;
    const myCenter = b.me.centerId || ((b.org.depts.find((d) => d.id === b.me.deptId) || {}).centerId || null);
    const opts = [['dept', '部门通知']];
    if (lvl <= 2) opts.unshift(['center', '中心通知']);
    if (lvl === 1) opts.unshift(['all', '全社通知']);
    const centers = b.org.centers.filter((c) => lvl === 1 || c.id === myCenter);
    const depts = b.org.depts.filter((d) => lvl === 1 || d.id === b.me.deptId || (lvl === 2 && d.centerId === myCenter));
    OA.modal({
      title: '发布通知',
      wide: true,
      body: `<div style="display:flex;flex-direction:column;gap:12px">
        <div class="field"><label>发放级别</label><select class="select" id="nScope">${opts.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></div>
        <div id="nAud" style="display:grid;gap:12px">${OA.deptPair('nAud', { centers, depts, centerId: myCenter || '', deptId: b.me.deptId || '', allowOffice: depts.some((d) => d.id === 'D0'), centerLabel: '发布到中心', deptLabel: '发布到部门' })}</div>
        <div class="field"><label>标题</label><input class="input" id="nTitle" placeholder="如：11 月全社例会安排" /></div>
        <div class="field"><label>正文（支持多级标题：# 一级 / ## 二级 / ### 三级）</label><textarea class="textarea" id="nBody" style="min-height:140px" placeholder="# 本周安排\n## 全体\n- 周一 08:00 提交周工作表\n## 各部门\n### 视听部\n- 完成迎新素材粗剪"></textarea>
          <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button class="btn btn-sm" data-h="# ">＋ 一级标题</button><button class="btn btn-sm" data-h="## ">＋ 二级标题</button><button class="btn btn-sm" data-h="### ">＋ 三级标题</button><span style="font-size:11px;color:var(--faint);align-self:center">未加标题的段落按全社通知展示</span></div></div>
        <div class="field"><label>额外推送站内消息给（可选）</label><div style="max-height:120px;overflow:auto;border:1px solid var(--line);border-radius:6px;padding:8px;display:flex;flex-wrap:wrap;gap:8px">
          ${b.users.filter((u) => !u.isVisitor).map((u) => `<label style="font-size:12px;display:flex;gap:4px;align-items:center"><input type="checkbox" class="nUser" value="${u.id}" /> ${OA.h(u.name)}</label>`).join('')}
        </div></div>
        <label style="font-size:12.5px;display:flex;gap:8px;align-items:center"><input type="checkbox" id="nPin" ${lvl === 1 ? '' : 'disabled'} /> 置顶（一级权限可修改）</label>
        <label style="font-size:12.5px;display:flex;gap:8px;align-items:center"><input type="checkbox" id="nAck" /> 要求强制确认（未确认留痕）</label>
      </div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="nOk">发布并推送</button>`,
      onMount(mask) {
        OA.bindDeptPair('nAud', { depts });
        mask.querySelectorAll('[data-h]').forEach((btn) => btn.addEventListener('click', () => {
          const body = mask.querySelector('#nBody');
          body.value += (body.value && !body.value.endsWith('\n') ? '\n' : '') + btn.dataset.h;
          body.focus();
        }));
        const sc = mask.querySelector('#nScope');
        const box = mask.querySelector('#nAud');
        const sync = () => {
          const v = sc.value;
          box.style.display = v === 'all' ? 'none' : 'grid';
          box.children[0].style.display = v === 'dept' ? 'none' : '';
          box.children[1].style.display = v === 'dept' ? '' : 'none';
        };
        sc.addEventListener('change', sync); sync();
        mask.querySelector('#nOk').addEventListener('click', async () => {
          const pushUsers = [...mask.querySelectorAll('.nUser:checked')].map((x) => x.value);
          try {
            await OA.api('POST', '/api/notices', {
              scope: sc.value, deptId: mask.querySelector('#nAudD').value, centerId: (mask.querySelector('#nAudC') || {}).value === 'DIRECT' ? null : (mask.querySelector('#nAudC') || {}).value,
              title: mask.querySelector('#nTitle').value.trim(), body: mask.querySelector('#nBody').value.trim(),
              pinned: mask.querySelector('#nPin').checked, requireAck: mask.querySelector('#nAck').checked, pushUsers,
            });
            OA.closeModal(); await OA.reload('notices'); OA.toast('通知已发布并推送', 'ok');
          } catch (e) { OA.toast(e.message, 'err'); }
        });
      },
    });
  }

  /* ---------------- 资料库 ---------------- */
  function sizeTxt(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n > 1024 ? Math.round(n / 1024) + ' KB' : n + ' B'; }
  function visTxt(v) { return ({ all: '全社', dept: '本部门', center: '本中心', level1: '仅一级', project: '项目内' })[v] || v; }
  function downloadBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  OA.views.files = function (root) {
    const b = OA.S.boot;
    const files = b.files || [];
    const canManageFiles = !b.me.isVisitor && ((b.perms || []).includes('manageFiles') || b.me.level === 1);
    const canUpload = !b.me.isVisitor && (b.perms || []).includes('uploadFile');
    const folders = [...new Set(files.map((f) => f.folder))];
    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:13px;color:var(--muted)">按部门 / 项目 / 目录归档，权限继承目录，可单独设置可见范围；下载全部留痕</div>
        <div class="toolbar" style="margin-left:auto">
          <input class="input" id="fq" placeholder="搜索文件名" style="height:32px;width:160px;font-size:12.5px" />
          ${canUpload ? '<button class="btn btn-primary btn-sm" data-a="up">＋ 上传文件</button>' : ''}
        </div>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">文件列表</div><span style="font-size:11.5px;color:var(--faint)">${files.length} 个文件｜单文件上限 30MB</span></div>
        <div class="table-wrap ptable">
          <table>
            <thead><tr><th>文件名</th><th style="width:100px">文件夹</th><th style="width:130px">归属</th><th style="width:120px">查看 / 下载</th><th style="width:70px">大小</th><th style="width:120px">上传人 / 时间</th><th style="width:60px">下载</th><th style="width:150px">操作</th></tr></thead>
            <tbody>${files.length ? files.map((f) => `<tr data-f="${f.id}">
              <td><div style="font-weight:500">${OA.h(f.name)} ${f.archived ? '<span class="tag tag-todo">已归档</span>' : ''}</div><div style="font-size:11px;color:var(--faint)">.${OA.h(f.ext || '')}</div></td>
              <td>${OA.h(f.folder)}</td>
              <td>${OA.h(U.deptName(f.deptId))}${f.projectId ? '<div style="font-size:11px;color:var(--faint)">' + OA.h((U.project(f.projectId) || {}).name || '') + '</div>' : ''}</td>
              <td><div style="font-size:11px;color:var(--muted)">查看：${OA.h(visTxt(f.viewLevel || 'all'))}</div><div style="font-size:11px;color:var(--muted)">下载：${OA.h(visTxt(f.downloadLevel || 'all'))}</div></td>
              <td>${sizeTxt(f.size)}</td>
              <td>${OA.h(U.userName(f.uploaderId))}<div style="font-size:11px;color:var(--faint)">${U.fmtTime(f.at)}</div></td>
              <td>${f.downloadCount || 0}</td>
              <td><div style="display:flex;gap:4px;flex-wrap:wrap">${f.canDownload ? `<button class="btn btn-sm" data-dl="${f.id}">下载</button>` : '<span class="tag tag-todo">禁止下载</span>'}
                ${canManageFiles ? `<button class="btn btn-sm btn-ghost" data-org="${f.id}">整理/权限</button>` : ''}
                ${b.me.level === 1 ? `<button class="btn btn-sm btn-danger" data-del="${f.id}">删除</button>` : ''}</div></td>
            </tr>`).join('') : '<tr><td colspan="8"><div class="empty">还没有文件，点右上角上传</div></td></tr>'}</tbody>
          </table>
        </div>
      </div>
      <div class="grid3">
        ${folders.length ? folders.map((fd) => `<div class="card"><div class="card-pad">
          <div style="font-size:12.5px;font-weight:600">📁 ${OA.h(fd)}</div>
          <div style="font-size:11.5px;color:var(--muted);margin-top:4px">${files.filter((f) => f.folder === fd).length} 个文件</div>
        </div></div>`).join('') : ''}
      </div>
    </div>`;

    root.querySelectorAll('[data-a="up"]').forEach((el) => el.addEventListener('click', uploadModal));
    root.querySelectorAll('[data-dl]').forEach((el) => el.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const f = files.find((x) => x.id === el.dataset.dl);
      try {
        const res = await OA.api('GET', `/api/files/${f.id}/download`);
        if (!res.ok) throw new Error('下载失败');
        downloadBlob(await res.blob(), f.name);
        OA.toast('已开始下载，记录已写入日志', 'ok');
      } catch (e) { OA.toast(e.message, 'err'); }
    }));
    root.querySelectorAll('[data-org]').forEach((el) => el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const f = files.find((x) => x.id === el.dataset.org);
      OA.modal({
        title: '文件整理 / 权限',
        body: `<div style="font-size:12.5px;margin-bottom:10px">${OA.h(f.name)}</div>
          <div class="form-grid">
            <div class="field"><label>文件名</label><input class="input" id="vName" value="${OA.h(f.name)}" /></div>
            <div class="field"><label>文件夹</label><input class="input" id="vFolder" value="${OA.h(f.folder)}" list="foldList" /><datalist id="foldList">${folders.map((x) => `<option value="${OA.h(x)}">`).join('')}</datalist></div>
            <div class="field"><label>查看权限</label><select class="select" id="vView">
              <option value="all" ${(f.viewLevel || 'all') === 'all' ? 'selected' : ''}>全社可查看</option>
              <option value="center" ${f.viewLevel === 'center' ? 'selected' : ''}>本中心可查看</option>
              <option value="dept" ${f.viewLevel === 'dept' ? 'selected' : ''}>本部门可查看</option>
              <option value="level1" ${f.viewLevel === 'level1' ? 'selected' : ''}>仅一级权限</option>
            </select></div>
            <div class="field"><label>下载权限</label><select class="select" id="vDown">
              <option value="all" ${(f.downloadLevel || 'all') === 'all' ? 'selected' : ''}>全社可下载</option>
              <option value="center" ${f.downloadLevel === 'center' ? 'selected' : ''}>本中心可下载</option>
              <option value="dept" ${f.downloadLevel === 'dept' ? 'selected' : ''}>本部门可下载</option>
              <option value="level1" ${f.downloadLevel === 'level1' ? 'selected' : ''}>禁止下载（仅一级）</option>
            </select></div>
            <label style="font-size:12.5px;display:flex;gap:8px;align-items:center;grid-column:1/-1"><input type="checkbox" id="vArc" ${f.archived ? 'checked' : ''} /> 归档（归档后仅一级可见，不计入常规目录）</label>
          </div>
          <div class="tip" style="margin-top:10px">修改会写入修改日志，历史版本与下载记录保留。</div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="vOk">保存</button>`,
        onMount(mask) {
          mask.querySelector('#vOk').addEventListener('click', async () => {
            try {
              await OA.api('PATCH', '/api/files/' + f.id, {
                name: mask.querySelector('#vName').value.trim() || f.name, folder: mask.querySelector('#vFolder').value.trim() || f.folder,
                viewLevel: mask.querySelector('#vView').value, downloadLevel: mask.querySelector('#vDown').value,
                archived: mask.querySelector('#vArc').checked,
              });
              OA.closeModal(); await OA.reload('files'); OA.toast('已保存并留痕', 'ok');
            } catch (e) { OA.toast(e.message, 'err'); }
          });
        },
      });
    }));
    root.querySelectorAll('[data-del]').forEach((el) => el.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const f = files.find((x) => x.id === el.dataset.del);
      if (!confirm(`确认删除「${f.name}」？该操作会二次确认并高亮记入日志，不可恢复。`)) return;
      try { await OA.api('DELETE', '/api/files/' + f.id); await OA.reload('files'); OA.toast('已删除', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
    }));
    const fq = root.querySelector('#fq');
    fq.addEventListener('input', () => {
      const k = fq.value.toLowerCase();
      root.querySelectorAll('tbody tr[data-f]').forEach((tr) => {
        tr.style.display = tr.textContent.toLowerCase().includes(k) ? '' : 'none';
      });
    });
  };

  function uploadModal() {
    const b = OA.S.boot;
    const myCenter = b.me.centerId || ((b.org.depts.find((d) => d.id === b.me.deptId) || {}).centerId || null);
    const depts = b.org.depts.filter((d) => b.me.level === 1 || d.id === b.me.deptId || (b.me.level === 2 && d.centerId === myCenter));
    const centers = b.org.centers.filter((c) => b.me.level === 1 || c.id === myCenter);
    OA.modal({
      title: '上传文件',
      body: `<div style="display:flex;flex-direction:column;gap:12px">
        <div class="field"><label>选择文件（≤30MB）</label><input class="input" type="file" id="upFile" /></div>
        <div class="field"><label>目录</label><input class="input" id="upFolder" placeholder="如：项目资料 / 章程制度 / 拍摄素材" /></div>
        ${OA.deptPair('upDept', { centers, depts, centerId: myCenter || '', deptId: b.me.deptId || '', disabled: b.me.level === 3, deptLabel: '归属部门' })}
        <div class="field"><label>关联项目（可选）</label><select class="select" id="upProj"><option value="">不关联</option>${b.projects.map((p) => `<option value="${p.id}">${OA.h(p.name)}</option>`).join('')}</select></div>
        <div class="field"><label>可见范围</label><select class="select" id="upVis"><option value="dept">本部门可见</option><option value="all">全社可见</option><option value="project">项目内可见</option><option value="level1">仅一级权限</option></select></div>
        <div class="grid2">
          <div class="field"><label>查看权限</label><select class="select" id="upView"><option value="all">全社</option><option value="center">本中心</option><option value="dept" selected>本部门</option><option value="level1">仅一级</option></select></div>
          <div class="field"><label>下载权限</label><select class="select" id="upDown"><option value="all">全社</option><option value="center">本中心</option><option value="dept" selected>本部门</option><option value="level1">禁止下载</option></select></div>
        </div>
        <div class="tip">上传会写入日志；同名文件建议在文件名后加版本号（如 v2）。</div>
      </div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="upOk">开始上传</button>`,
      onMount(mask) {
        OA.bindDeptPair('upDept', { depts });
        mask.querySelector('#upOk').addEventListener('click', async () => {
          const input = mask.querySelector('#upFile');
          if (!input.files.length) return OA.toast('请先选择文件', 'err');
          const file = input.files[0];
          if (file.size > 30 * 1024 * 1024) return OA.toast('文件超过 30MB', 'err');
          const btn = mask.querySelector('#upOk'); btn.disabled = true; btn.textContent = '上传中…';
          try {
            const content = await new Promise((rs, rj) => {
              const fr = new FileReader();
              fr.onload = () => rs(String(fr.result).split(',')[1] || '');
              fr.onerror = rj; fr.readAsDataURL(file);
            });
            await OA.api('POST', '/api/files', {
              name: file.name, content, type: file.type || 'application/octet-stream', folder: mask.querySelector('#upFolder').value.trim() || '未分类',
              deptId: mask.querySelector('#upDeptD').value, projectId: mask.querySelector('#upProj').value || null,
              visibility: mask.querySelector('#upVis').value,
              viewLevel: mask.querySelector('#upView').value, downloadLevel: mask.querySelector('#upDown').value,
            });
            OA.closeModal(); await OA.reload('files'); OA.toast('上传成功', 'ok');
          } catch (e) { btn.disabled = false; btn.textContent = '开始上传'; OA.toast(e.message, 'err'); }
        });
      },
    });
  }

  /* ---------------- 成员与组织 ---------------- */
  OA.views.members = function (root) {
    const b = OA.S.boot;
    const users = b.users.slice().sort((x, y) => x.level - y.level || String(x.name).localeCompare(String(y.name), 'zh'));
    const lvl = (n) => `<span class="lvl lvl-${n}">${U.LEVEL_NAME[n] || '访客'}</span>`;
    const org = b.org;
    const canManageOrg = !b.me.isVisitor && ((b.perms || []).includes('manageOrg') || b.me.isTop);
    const groups = (org.groups || []);

    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:13px;color:var(--muted)">管理委员会仅作架构展示；实际部署为办公室 → 三个中心 → 各中心两个部门；项目组独立临时组建</div>
        <div class="toolbar" style="margin-left:auto">
          ${canManageOrg ? '<button class="btn btn-sm" data-a="newgroup">＋ 项目组</button>' : ''}
          ${!b.me.isVisitor ? '<button class="btn btn-sm" data-a="chgdept">申请更换部门</button>' : ''}
        </div>
      </div>
      <div class="grid2">
        <div class="card">
          <div class="card-head"><div class="card-title">组织架构</div><span style="font-size:11.5px;color:var(--faint)">${users.length} 名成员</span></div>
          <div class="card-pad org-tree">
            <div class="org-node" style="border-color:#D8E2F1;background:linear-gradient(180deg,#F6F9FE,#fff)">
              <div class="t">🏛 管理委员会</div>
              <div class="s">社团最高议事机构：社长任主席，办公室正副主任为常委，各中心主任为委员；仅展示，不单独设立机构</div>
              <div class="org-depts" style="margin-top:8px">
                ${(b.committee || []).map((m) => `<span><b>${m.role === 'chair' ? '主席' : m.role === 'secretary' ? '秘书长' : m.role === 'standing' ? '常委' : '委员'}</b>　${OA.h(U.userName(m.userId))}（${OA.h(m.title || '')}）</span>`).join('') || '<span>暂无</span>'}
              </div>
              ${users.filter((u) => u.role === 'honor').map((u) => `<div class="s" style="margin-top:6px">荣誉社长 ${OA.h(u.name)}</div>`).join('')}
            </div>
            <div class="org-node"><div class="t">📋 办公室 · 常务办公机构</div>
              <div class="s">主任（秘书长）｜副主任（常委）；署理社团任务：资料归档 · 通知传达 · 绩效考核 · 经费管理 · 指导跟进各中心</div>
              <div class="org-depts">${users.filter((u) => u.deptId === 'D0').map((u) => `<span>${OA.h(u.name)} · ${OA.h(u.title)}</span>`).join('')}</div></div>
            ${org.centers.map((c) => `<div class="org-node">
              <div class="t">▣ ${OA.h(c.name)}</div>
              <div class="s">${OA.h(c.duty || '')}</div>
              <div class="org-depts">${org.depts.filter((d) => d.centerId === c.id).map((d) => `<span>${OA.h(d.name)}${d.duty ? '·' + OA.h(d.duty) : ''}</span>`).join('')}</div>
            </div>`).join('')}
            <div class="org-node" style="border-style:dashed">
              <div class="t">◇ 项目组 · 独立临时团队</div>
              <div class="s">跨部门临时组建，权限由办公室与主席设置，任务与进度单独成线</div>
              <div class="org-depts">${groups.map((g) => `<span>${OA.h(g.name)}</span>`).join('') || '<span>暂无项目组</span>'}</div>
            </div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px">
          ${canManageOrg && (b.regReqs || []).length ? `<div class="card">
            <div class="card-head"><div class="card-title">注册审批</div><span class="tag tag-review">${(b.regReqs || []).filter((r) => r.status === 'pending').length} 待处理</span></div>
            ${(b.regReqs || []).map((r) => `<div class="appr">
              <div class="ap-main"><div class="ap-title" style="font-size:12.5px">${OA.h(r.name)} ${r.status === 'pending' ? '<span class="tag tag-review">待审批</span>' : `<span class="tag ${r.status === 'approved' ? 'tag-done' : 'tag-late'}">${r.status === 'approved' ? '已通过' : '已驳回'}</span>`}</div>
                <div class="ap-sub">${OA.h(U.centerName(r.centerId))} · ${OA.h(U.deptName(r.deptId))}｜${OA.h(r.phone || r.email || '')}｜${U.fmtTime(r.at)}${r.note ? '｜' + OA.h(r.note) : ''}</div></div>
              ${r.status === 'pending' ? `<div class="ap-act"><button class="btn btn-sm btn-primary" data-reg="${r.id}" data-x="ok">通过</button><button class="btn btn-sm btn-danger" data-reg="${r.id}" data-x="no">驳回</button></div>` : ''}
            </div>`).join('')}
          </div>` : ''}
          <div class="card">
            <div class="card-head"><div class="card-title">权限矩阵</div></div>
            <div class="card-pad" style="font-size:12px;line-height:1.9;color:var(--muted)">
              <b style="color:var(--navy)">一级</b>：修改 / 上传 / 下载全部表单与文件 · 审批 · 导出全社<br />
              <b style="color:var(--ink-2)">二级</b>：导出本部门内容 · 下载许可文件 · 审批本中心<br />
              <b style="color:var(--ink-2)">三级</b>：查看 · 提交申请 · 报名（不导出、不上传）<br />
              <b style="color:var(--ink-2)">访客</b>：仅查看工作任务与公开通知<br />
              <span style="font-size:11.5px;color:var(--faint)">各审批与发布权限由主席在管理后台逐项授权到具体个人；办公室主任负责组织与日常管理。</span>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><div class="card-title">成员名单</div>
          <div class="toolbar">${canManageOrg ? '<span style="font-size:11.5px;color:var(--faint)">办公室与主席可调整成员部门、职务与权限；初始密码 Oa@123456</span>' : '<span style="font-size:11.5px;color:var(--faint)">成员与组织由办公室及主席管理</span>'}</div></div>
        <div class="table-wrap ptable">
          <table><thead><tr><th>成员</th><th style="width:160px">职务</th><th style="width:150px">中心 / 部门</th><th style="width:110px">权限</th><th style="width:80px">状态</th><th style="width:150px">操作</th></tr></thead>
          <tbody>${users.map((u) => `<tr>
            <td><div style="display:flex;align-items:center;gap:8px">${U.avatar(u, 26)}<div><div style="font-weight:500">${OA.h(u.name)}</div><div style="font-size:11px;color:var(--faint)">${OA.h(u.username)}</div></div></div></td>
            <td>${OA.h(u.title)}</td>
            <td>${OA.h(U.centerName(u.centerId))}${u.deptId ? ' · ' + OA.h(U.deptName(u.deptId)) : ''}</td>
            <td>${lvl(u.level)}</td>
            <td><span class="tag ${u.status === 'active' ? 'tag-done' : 'tag-todo'}">${u.status === 'active' ? '在用' : '停用'}</span></td>
            <td>${canManageOrg ? `<div style="display:flex;gap:4px"><button class="btn btn-sm" data-usr="${u.id}">调整</button><button class="btn btn-sm btn-ghost" data-pw="${u.id}">重置密码</button></div>` : '<span style="color:var(--faint);font-size:11.5px">—</span>'}</td>
          </tr>`).join('')}</tbody></table>
        </div>
      </div>
    </div>`;

    root.querySelectorAll('[data-reg]').forEach((el) => el.addEventListener('click', () => regModal(el.dataset.reg, el.dataset.x)));
    root.querySelectorAll('[data-usr]').forEach((el) => el.addEventListener('click', () => userModal(el.dataset.usr)));
    root.querySelectorAll('[data-pw]').forEach((el) => el.addEventListener('click', async () => {
      if (!confirm('确认重置该账号密码为 Oa@123456？对方下次登录需重新设置。')) return;
      try { await OA.api('PATCH', '/api/users/' + el.dataset.pw, { resetPassword: true }); await OA.reload('members'); OA.toast('已重置，初始密码 Oa@123456', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
    }));
    root.querySelectorAll('[data-a="newgroup"]').forEach((el) => el.addEventListener('click', () => {
      OA.modal({
        title: '新建独立项目组',
        body: `<div class="field"><label>项目组名称</label><input class="input" id="gName" placeholder="如：东垸薪筑影像项目组" /></div>
          <div class="field"><label>说明</label><textarea class="textarea" id="gNote" placeholder="临时跨部门团队，任务独立成线"></textarea></div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="gOk">创建</button>`,
        onMount(m) {
          m.querySelector('#gOk').addEventListener('click', async () => {
            const name = m.querySelector('#gName').value.trim();
            if (!name) return OA.toast('请填写名称', 'err');
            try { await OA.api('POST', '/api/org/group', { name, note: m.querySelector('#gNote').value.trim() }); OA.closeModal(); await OA.reload('members'); OA.toast('项目组已创建', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
          });
        },
      });
    }));
    root.querySelectorAll('[data-a="chgdept"]').forEach((el) => el.addEventListener('click', () => {
      OA.modal({
        title: '申请更换部门',
        body: `${OA.deptPair('cgDept', { centerId: b.me.centerId || '', deptId: '' })}
          <div class="field" style="margin-top:12px"><label>申请理由</label><textarea class="textarea" id="cgReason" placeholder="说明希望调整的部门与原因"></textarea></div>
          <div class="tip" style="margin-top:10px">提交后由办公室审批，通过后自动调整所属中心与部门。</div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="cgOk">提交申请</button>`,
        onMount(m) {
          OA.bindDeptPair('cgDept');
          m.querySelector('#cgOk').addEventListener('click', async () => {
            const deptId = m.querySelector('#cgDeptD').value;
            const reason = m.querySelector('#cgReason').value.trim();
            if (!deptId || !reason) return OA.toast('请选择目标部门并填写理由', 'err');
            try {
              await OA.api('POST', '/api/approvals', {
                type: 'dept_change', targetDeptId: deptId,
                fields: { '现部门': U.deptName(b.me.deptId) || '—', '目标中心': U.centerName(m.querySelector('#cgDeptC').value === 'DIRECT' ? null : m.querySelector('#cgDeptC').value) || '办公室（直属）', '目标部门': U.deptName(deptId), '变更理由': reason },
              });
              OA.closeModal(); OA.toast('申请已提交办公室', 'ok');
            } catch (e) { OA.toast(e.message, 'err'); }
          });
        },
      });
    }));
  };

  function regModal(id, action) {
    const r = (OA.S.boot.regReqs || []).find((x) => x.id === id);
    if (!r) return;
    if (action === 'no') {
      OA.modal({
        title: '驳回注册申请',
        body: `<div style="font-size:12.5px;margin-bottom:10px">${OA.h(r.name)} 申请加入 ${OA.h(U.deptName(r.deptId))}</div>
          <div class="field"><label>驳回原因（必填，将通知申请人）</label><textarea class="textarea" id="rjNote"></textarea></div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-danger" id="rjOk">确认驳回</button>`,
        onMount(mask) {
          mask.querySelector('#rjOk').addEventListener('click', async () => {
            const note = mask.querySelector('#rjNote').value.trim();
            if (!note) return OA.toast('请填写驳回原因', 'err');
            try { await OA.api('POST', `/api/admin/regreqs/${id}`, { action: 'reject', note }); OA.closeModal(); await OA.reload('members'); OA.toast('已驳回', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
          });
        },
      });
      return;
    }
    const depts = OA.S.boot.org.depts;
    OA.modal({
      title: '通过注册并分配权限',
      body: `<div style="font-size:12.5px;margin-bottom:12px">申请人 <b>${OA.h(r.name)}</b>｜${OA.h(r.phone || r.email || '')}｜备注：${OA.h(r.note || '—')}</div>
        <div class="form-grid">
          ${OA.deptPair('rgD', { depts, centerId: r.centerId || '', deptId: r.deptId, deptLabel: '分配部门' })}
          <div class="field"><label>权限级别</label><select class="select" id="rgL"><option value="3" selected>三级（执行级·默认）</option><option value="2">二级（管理级）</option><option value="1">一级（管理员级）</option></select></div>
          <div class="field"><label>职务</label><input class="input" id="rgT" value="部员" /></div>
          <div class="field"><label>登录账号</label><input class="input" id="rgU" value="member${(OA.S.boot.users || []).length + 1}" /></div>
        </div>
        <div class="tip" style="margin-top:12px">初始密码 <b>Oa@123456</b>，首次登录强制修改；开通后请把账号告知本人。</div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="rgOk">通过并开通</button>`,
      onMount(mask) {
        OA.bindDeptPair('rgD', { depts });
        mask.querySelector('#rgOk').addEventListener('click', async () => {
          try {
            const res = await OA.api('POST', `/api/admin/regreqs/${id}`, {
              action: 'approve', deptId: mask.querySelector('#rgDD').value, level: Number(mask.querySelector('#rgL').value),
              title: mask.querySelector('#rgT').value.trim(), username: mask.querySelector('#rgU').value.trim(),
            });
            OA.closeModal(); await OA.reload('members');
            OA.modal({ title: '账号已开通', body: `<div style="font-size:13px;line-height:2">姓名：<b>${OA.h(r.name)}</b><br />账号：<b>${OA.h(res.account)}</b><br />初始密码：<b>${OA.h(res.initPassword)}</b><br /><span style="color:var(--muted);font-size:12px">请把账号与初始密码发给本人，首次登录会强制改密。</span></div>`, footer: '<button class="btn btn-primary" data-close>完成</button>' });
          } catch (e) { OA.toast(e.message, 'err'); }
        });
      },
    });
  }

  function userModal(id) {
    const u = OA.S.boot.users.find((x) => x.id === id);
    const depts = OA.S.boot.org.depts;
    const centers = OA.S.boot.org.centers;
    OA.modal({
      title: `调整账号 · ${u.name}`,
      body: `<div class="form-grid">
        <div class="field"><label>权限级别</label><select class="select" id="uL">${[1, 2, 3].map((n) => `<option value="${n}" ${u.level === n ? 'selected' : ''}>${U.LEVEL_NAME[n]}</option>`).join('')}</select></div>
        ${OA.deptPair('uDept', { centers, depts, centerId: u.centerId || '', deptId: u.deptId || '', allowEmptyDept: true })}
        <div class="field"><label>职务</label><input class="input" id="uT" value="${OA.h(u.title)}" /></div>
        <div class="field"><label>账号状态</label><select class="select" id="uS"><option value="active" ${u.status === 'active' ? 'selected' : ''}>在用</option><option value="disabled" ${u.status === 'disabled' ? 'selected' : ''}>停用</option></select></div>
      </div>
      <div class="tip warn" style="margin-top:12px">权限变更、部门调整、停用都会写入修改日志并高亮记录；不能撤销自己的管理员权限，也不能停用自己。</div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="uOk">保存调整</button>`,
      onMount(mask) {
        const pair = OA.bindDeptPair('uDept', { depts, allowEmptyDept: true });
        mask.querySelector('#uOk').addEventListener('click', async () => {
          try {
            await OA.api('PATCH', '/api/users/' + u.id, {
              level: Number(mask.querySelector('#uL').value), deptId: pair.dept(),
              centerId: pair.center() === 'DIRECT' ? null : pair.center(),
              title: mask.querySelector('#uT').value.trim(), status: mask.querySelector('#uS').value, note: '管理员调整账号',
            });
            OA.closeModal(); await OA.reload('members'); OA.toast('已保存并记入日志', 'ok');
          } catch (e) { OA.toast(e.message, 'err'); }
        });
      },
    });
  }

  /* ---------------- 修改日志 ---------------- */
  OA.views.logs = function (root) {
    const b = OA.S.boot;
    const params = { keyword: '', action: '', module: '', from: '', to: '' };
    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:13px;color:var(--muted)">${b.me.level === 1 ? '全社操作留痕，日志不可删除或修改' : '你的操作记录（全量日志仅一级权限可查看）'}</div>
        <div class="toolbar" style="margin-left:auto">
          ${b.me.level === 1 ? '<button class="btn btn-sm" data-a="read">标记已读</button><button class="btn btn-sm" data-a="csv">导出日志</button>' : ''}
        </div>
      </div>
      <div class="card">
        <div class="card-head" style="flex-wrap:wrap;gap:8px">
          <div class="card-title">操作日志</div>
          <div class="toolbar" style="margin-left:auto">
            <select class="select" id="lgAct" style="height:30px;font-size:12.5px"><option value="">全部动作</option>${Object.entries(U.ACT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
            <select class="select" id="lgMod" style="height:30px;font-size:12.5px"><option value="">全部模块</option><option value="task">任务</option><option value="project">项目</option><option value="user">账号</option><option value="approval">审批</option><option value="file">文件</option><option value="notice">通知</option><option value="permission">越权拦截</option><option value="system">系统</option></select>
            <input class="input" type="date" id="lgFrom" style="height:30px;width:130px;font-size:12px" />
            <input class="input" type="date" id="lgTo" style="height:30px;width:130px;font-size:12px" />
            <input class="input" id="lgQ" placeholder="人 / 对象 / 关键词" style="height:30px;width:150px;font-size:12.5px" />
            <button class="btn btn-sm" data-a="query">查询</button>
          </div>
        </div>
        <div class="table-wrap ptable" id="logTable" style="max-height:620px"><div class="empty">加载中…</div></div>
      </div>
    </div>`;

    async function load() {
      const q = new URLSearchParams();
      if (params.keyword) q.set('keyword', params.keyword);
      if (params.action) q.set('action', params.action);
      if (params.module) q.set('module', params.module);
      if (params.from) q.set('from', params.from);
      if (params.to) q.set('to', params.to);
      try {
        const r = await OA.api('GET', '/api/logs?' + q.toString());
        const rows = r.rows;
        root.querySelector('#logTable').innerHTML = `<table>
          <thead><tr><th style="width:132px">时间</th><th style="width:110px">操作人</th><th style="width:76px">动作</th><th style="width:80px">模块</th><th>对象与变更</th><th style="width:150px">原因</th><th style="width:120px">IP</th></tr></thead>
          <tbody>${rows.length ? rows.map((l) => `<tr>
            <td style="white-space:nowrap">${U.fmtTime(l.at)}</td>
            <td>${OA.h(l.userName)}</td>
            <td><span class="tag ${l.action === 'delete' || l.action === 'deny' ? 'tag-late' : l.action === 'approve' ? 'tag-done' : l.action === 'login' ? 'tag-todo' : 'tag-doing'}">${OA.h(U.ACT[l.action] || l.action)}</span></td>
            <td>${OA.h(({ task: '任务', project: '项目', user: '账号', approval: '审批', file: '文件', notice: '通知', permission: '权限', system: '系统', weekly: '周重点' })[l.targetType] || l.targetType)}</td>
            <td><div style="font-weight:500">${OA.h(l.targetName || '—')}</div>
              ${(l.changes || []).length ? `<div style="font-size:11px;color:var(--muted);margin-top:2px">${l.changes.map((c) => `${OA.h(c.label)}：<span style="color:var(--faint)">${OA.h(String(c.old || '空'))}</span> → <b>${OA.h(String(c.new || '空'))}</b>`).join('；')}</div>` : ''}</td>
            <td style="color:var(--muted);font-size:11.5px">${OA.h(l.reason || '')}</td>
            <td style="color:var(--faint);font-size:11px">${OA.h(l.ip || '')}</td>
          </tr>`).join('') : '<tr><td colspan="7"><div class="empty">没有符合条件的日志</div></td></tr>'}</tbody></table>
          <div style="padding:8px 14px;font-size:11.5px;color:var(--faint)">共 ${r.total} 条，最多显示最近 500 条</div>`;
      } catch (e) { root.querySelector('#logTable').innerHTML = `<div class="empty">${OA.h(e.message)}</div>`; }
    }
    load();

    root.querySelectorAll('[data-a="query"]').forEach((el) => el.addEventListener('click', () => {
      params.action = root.querySelector('#lgAct').value;
      params.module = root.querySelector('#lgMod').value;
      params.from = root.querySelector('#lgFrom').value;
      params.to = root.querySelector('#lgTo').value;
      params.keyword = root.querySelector('#lgQ').value.trim();
      load();
    }));
    root.querySelectorAll('[data-a="read"]').forEach((el) => el.addEventListener('click', async () => {
      try { await OA.api('POST', '/api/logs/read'); await OA.reload('logs'); OA.toast('已标记为已读', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
    }));
    root.querySelectorAll('[data-a="csv"]').forEach((el) => el.addEventListener('click', async () => {
      try { const res = await OA.api('GET', '/api/export/logs.csv'); downloadBlob(await res.blob(), '修改日志.csv'); } catch (e) { OA.toast(e.message, 'err'); }
    }));
  };

  /* ---------------- 管理后台（仅主席、办公室主任可见；权限配置仅主席） ---------------- */
  const PERM_KEYS = [
    ['publishNotice', '发布通知'], ['approveFinance', '财务联签'], ['manageOrg', '成员与组织'], ['manageFiles', '资料库权限'],
    ['viewLogs', '查看修改日志'], ['managePermissions', '权限配置'], ['createProject', '新建事件/项目'], ['createForm', '创建收集表'],
    ['exportTasks', '导出工作数据'], ['uploadFile', '上传文件'],
  ];
  OA.views.admin = function (root) {
    const b = OA.S.boot;
    const s = b.system || {};
    const isChair = !!b.me.isChair;
    const grants = s.permGrants || {};
    root.innerHTML = `<div class="page">
      <div class="tip">${isChair ? '你是主席：可配置职能权限与分级审批人；所有配置变更写入修改日志。' : '你是办公室主任：可维护系统参数与组织，权限配置仅主席可修改。'}</div>
      <div class="grid2">
        <div class="card">
          <div class="card-head"><div class="card-title">系统参数</div></div>
          <div class="card-pad" style="display:flex;flex-direction:column;gap:14px">
            <div class="form-grid">
              <div class="field"><label>到期提醒提前天数</label><input class="input" type="number" id="setAdv" value="${s.advanceDays || 1}" min="0" max="14" /></div>
              <div class="field"><label>公告对访客公开</label><select class="select" id="setPublic"><option value="1" ${s.noticePublic !== false ? 'selected' : ''}>公开</option><option value="0" ${s.noticePublic === false ? 'selected' : ''}>不公开</option></select></div>
            </div>
            <div class="field"><label>社名</label><input class="input" id="setName" value="${OA.h(s.orgName || '话艺社')}" /></div>
            <div class="field"><label>系统版本</label><input class="input" value="v3.0 · 2026.11" disabled /></div>
            <button class="btn btn-primary" id="saveSet" style="align-self:flex-start">保存参数</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card">
            <div class="card-head"><div class="card-title">组织架构管理</div><span style="font-size:11.5px;color:var(--faint)">办公室与主席可维护</span></div>
            <div class="card-pad" style="display:flex;flex-direction:column;gap:10px">
              <div class="toolbar"><input class="input" id="orgName" placeholder="新部门 / 项目组名称" style="flex:1" />
                <select class="select" id="orgType" style="width:110px"><option value="dept">部门</option><option value="group">独立项目组</option></select>
                <select class="select" id="orgCenter" style="width:150px">${b.org.centers.map((c) => `<option value="${c.id}">${OA.h(c.name)}</option>`).join('')}</select>
                <button class="btn" id="orgOk">添加</button></div>
              <div class="tip">项目组为独立临时跨部门团队，不挂靠中心；部门与项目组变更即时同步到任务、审批与统计口径。</div>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><div class="card-title">数据与安全</div></div>
            <div class="card-pad" style="display:flex;flex-direction:column;gap:10px">
              <button class="btn" id="backup">下载完整数据备份（db.json）</button>
              <button class="btn" id="logsCsv">导出全量修改日志（CSV）</button>
              <div class="tip warn">备份包含账号、组织、任务、审批、文件索引与日志，请存放于办公室受控位置，不要外传。</div>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><div class="card-title">职能权限配置（按具体个人授权）</div><span style="font-size:11.5px;color:var(--faint)">${isChair ? '主席专属' : '仅主席可修改'}</span></div>
        <div class="table-wrap ptable"><table><thead><tr><th style="width:150px">职能权限</th><th>授权成员（勾选即生效；主席与办公室主任默认最高权限）</th></tr></thead><tbody>
          ${PERM_KEYS.map(([k, label]) => `<tr><td><b>${label}</b><div style="font-size:11px;color:var(--faint)">${k}</div></td><td>
            <div style="display:flex;flex-wrap:wrap;gap:6px 12px">${b.users.filter((u) => !u.isVisitor).map((u) => `<label style="font-size:11.5px;display:flex;gap:4px;align-items:center"><input type="checkbox" class="perm-${k}" value="${u.id}" ${(grants[k] || []).includes(u.id) ? 'checked' : ''} ${isChair ? '' : 'disabled'} ${u.isTop ? 'checked disabled' : ''} /> ${OA.h(u.name)}</label>`).join('')}</div>
          </td></tr>`).join('')}
        </tbody></table></div>
        <div style="padding:10px 14px;display:flex;align-items:center;gap:10px">
          <span style="font-size:11.5px;color:var(--faint)">勾选后对应成员即可获得该职能；撤销即时生效，全部变更留痕。</span>
          ${isChair ? '<button class="btn btn-primary btn-sm" id="savePerms" style="margin-left:auto">保存权限配置</button>' : ''}
        </div>
      </div>

      <div class="card">
        <div class="card-head"><div class="card-title">审批流配置（现行规则）</div></div>
        <div class="table-wrap ptable"><table><thead><tr><th>表单类型</th><th>审批路径</th><th>抄送</th></tr></thead><tbody>
          <tr><td>请假申请</td><td>请假类型 → 办公室主任</td><td>主席</td></tr>
          <tr><td>经费报销 / 用款申请</td><td>主席 → 办公室主任 → 三位中心主任（五方全部通过）</td><td>办公室、主席</td></tr>
          <tr><td>设备申请</td><td>归属中心主任 → 通过</td><td>办公室、主席</td></tr>
          <tr><td>报名 / 退出报名</td><td>事件责任人 / 办公室</td><td>责任人所属中心主任、办公室、主席</td></tr>
          <tr><td>部门变更</td><td>办公室 → 通过</td><td>主席</td></tr>
          <tr><td>其他申请</td><td>归属中心主任 → 办公室</td><td>主席</td></tr>
        </tbody></table></div>
        <div style="padding:10px 14px;font-size:11.5px;color:var(--faint)">财务类通过后自动归入「通知公告 · 财务公开」，固定排在最后。抄送仅通知，不参与审批。</div>
      </div>

      <div class="card">
        <div class="card-head"><div class="card-title">数据规模</div></div>
        <div class="card-pad kpis">
          <div class="kpi"><div class="k-label">账号</div><div class="k-val">${b.users.length}</div></div>
          <div class="kpi"><div class="k-label">任务</div><div class="k-val">${b.stats.total}</div></div>
          <div class="kpi"><div class="k-label">事件/项目</div><div class="k-val">${b.projects.length}</div></div>
          <div class="kpi"><div class="k-label">文件</div><div class="k-val">${b.files.length}</div></div>
          <div class="kpi"><div class="k-label">审批单</div><div class="k-val">${(b.approvals || []).length}</div></div>
        </div>
      </div>
    </div>`;

    root.querySelector('#saveSet').addEventListener('click', async () => {
      try {
        await OA.api('POST', '/api/admin/settings', {
          advanceDays: Number(root.querySelector('#setAdv').value) || 1,
          noticePublic: root.querySelector('#setPublic').value === '1',
          orgName: root.querySelector('#setName').value.trim(),
        });
        await OA.reload('admin'); OA.toast('参数已保存', 'ok');
      } catch (e) { OA.toast(e.message, 'err'); }
    });
    const sp = root.querySelector('#savePerms');
    if (sp) sp.addEventListener('click', async () => {
      const permGrants = {};
      for (const [k] of PERM_KEYS) permGrants[k] = [...root.querySelectorAll(`.perm-${k}:checked`)].map((x) => x.value);
      try {
        await OA.api('POST', '/api/admin/settings', { permGrants });
        await OA.reload('admin'); OA.toast('权限配置已保存并留痕', 'ok');
      } catch (e) { OA.toast(e.message, 'err'); }
    });
    root.querySelector('#orgOk').addEventListener('click', async () => {
      const name = root.querySelector('#orgName').value.trim();
      if (!name) return OA.toast('请填写名称', 'err');
      try {
        await OA.api('POST', '/api/org/' + root.querySelector('#orgType').value, { name, centerId: root.querySelector('#orgCenter').value });
        await OA.reload('admin'); OA.toast('已添加', 'ok');
      } catch (e) { OA.toast(e.message, 'err'); }
    });
    root.querySelector('#backup').addEventListener('click', async () => {
      try { const res = await OA.api('GET', '/api/admin/backup'); downloadBlob(await res.blob(), `OA备份-${b.today}.json`); OA.toast('备份已下载', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
    });
    root.querySelector('#logsCsv').addEventListener('click', async () => {
      try { const res = await OA.api('GET', '/api/export/logs.csv'); downloadBlob(await res.blob(), '修改日志.csv'); } catch (e) { OA.toast(e.message, 'err'); }
    });
  };
  /* ---------------- 事务对接 / 会议纪要 ---------------- */
  OA.views.contacts = function (root) {
    const b = OA.S.boot;
    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:13px;color:var(--muted)">会议纪要自动识别为行动项，经人工确认后同步到工作进度、甘特图与看板；对外对接单独留痕</div>
        <div class="toolbar" style="margin-left:auto">
          <button class="btn" data-a="meeting">＋ 记录会议</button>
          <button class="btn btn-primary" data-a="new">＋ 新建对接</button>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">对接记录</div><span style="font-size:11.5px;color:var(--faint)">共 <b id="ctCount">0</b> 条｜到期自动提醒负责人</span></div>
        <div class="table-wrap ptable" id="ctTable"><div class="empty">加载中…</div></div>
      </div>
      <div class="card">
        <div class="card-head"><div class="card-title">会议纪要</div><span style="font-size:11.5px;color:var(--faint)">AI 识别行动项，确认后自动生成任务</span></div>
        <div id="mtList" style="padding:6px 0"><div class="empty">加载中…</div></div>
      </div>
    </div>`;

    async function load() {
      try {
        const r = await OA.api('GET', '/api/contacts');
        const rows = r.contacts || [];
        root.querySelector('#ctCount').textContent = rows.length;
        root.querySelector('#ctTable').innerHTML = rows.length ? `<table>
          <thead><tr><th style="width:150px">单位 / 对接人</th><th>对接事项与进展</th><th style="width:140px">关联项目</th><th style="width:110px">负责人</th><th style="width:92px">下次跟进</th><th style="width:80px">状态</th><th style="width:64px">操作</th></tr></thead>
          <tbody>${rows.map((c) => {
            const p = c.projectId ? b.projects.find((x) => x.id === c.projectId) : null;
            const left = c.nextFollow ? U.daysLeft(c.nextFollow) : null;
            const follow = c.nextFollow ? `<div style="font-size:11px;color:${left < 0 ? 'var(--danger)' : left === 0 ? 'var(--warn)' : 'var(--muted)'}">${left < 0 ? `逾期 ${-left} 天` : left === 0 ? '今天跟进' : `${left} 天后`}</div>` : '<span class="muted">—</span>';
            return `<tr>
              <td><b>${OA.h(c.org || '未填写单位')}</b><div style="font-size:11.5px;color:var(--muted);margin-top:2px">${OA.h(c.person || '')}</div></td>
              <td><div class="t-title">${OA.h(c.item)}</div><div style="font-size:11.5px;color:var(--muted);margin-top:3px;line-height:1.5">${OA.h(c.progress || '暂无进展')}</div>${c.note ? `<div style="font-size:11px;color:var(--faint);margin-top:3px">备注：${OA.h(c.note)}</div>` : ''}</td>
              <td>${p ? `<span class="tag" style="background:${p.color || '#004098'}1a;color:${p.color || '#004098'}">${OA.h(p.name)}</span>` : '<span class="muted">—</span>'}</td>
              <td>${U.avatar(U.user(c.ownerId), 20)} <span style="font-size:12px;margin-left:4px">${OA.h(U.userName(c.ownerId))}</span></td>
              <td>${c.nextFollow ? `<div style="font-size:12px">${c.nextFollow.slice(5)}</div>${follow}` : '<span class="muted">—</span>'}</td>
              <td><span class="tag ${c.status === 'done' ? 'tag-done' : 'tag-doing'}">${c.status === 'done' ? '已完结' : '跟进中'}</span></td>
              <td><button class="btn btn-sm" data-edit="${OA.h(c.id)}">跟进</button></td>
            </tr>`;
          }).join('')}</tbody></table>` : '<div class="empty">还没有对接记录，点右上角「＋ 新建对接」开始</div>';

        const ms = r.meetings || [];
        root.querySelector('#mtList').innerHTML = ms.length ? ms.map((m) => {
          const p = m.projectId ? b.projects.find((x) => x.id === m.projectId) : null;
          return `<div style="padding:13px 18px;border-bottom:1px solid var(--line-soft)">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <b style="font-size:13.5px">${OA.h(m.title)}</b>
              <span class="tag">${OA.h(m.date)}</span>
              ${m.place ? `<span style="font-size:11.5px;color:var(--faint)">${OA.h(m.place)}</span>` : ''}
              ${p ? `<span class="tag" style="background:${p.color || '#004098'}1a;color:${p.color || '#004098'}">${OA.h(p.name)}</span>` : ''}
              <span style="margin-left:auto;display:flex;align-items:center">${(m.attendees || []).slice(0, 5).map((id) => U.avatar(U.user(id), 22)).join('')}</span>
            </div>
            <div style="font-size:12px;color:var(--ink-2);margin-top:7px;line-height:1.65;white-space:pre-wrap">${OA.h(m.conclusion || '')}</div>
          </div>`;
        }).join('') : '<div class="empty">还没有会议纪要</div>';

        root.querySelectorAll('[data-edit]').forEach((el) => el.addEventListener('click', () => {
          const c = rows.find((x) => x.id === el.dataset.edit);
          contactModal(c, load);
        }));
      } catch (e) { OA.toast(e.message, 'err'); }
    }

    function contactModal(c, done) {
      const b = OA.S.boot;
      const sel = (v, list) => list.map(([id, name]) => `<option value="${id}" ${v === id ? 'selected' : ''}>${OA.h(name)}</option>`).join('');
      OA.modal({
        title: c ? '跟进对接记录' : '新建对接记录',
        wide: true,
        body: `<div class="form-grid">
          <div class="field"><label>对接单位</label><input class="input" id="cOrg" value="${OA.h(c ? c.org : '')}" placeholder="如 校团委" /></div>
          <div class="field"><label>对接人</label><input class="input" id="cPerson" value="${OA.h(c ? c.person : '')}" placeholder="如 王老师" /></div>
          <div class="field" style="grid-column:1/-1"><label>对接事项 <b style="color:var(--danger)">*</b></label><input class="input" id="cItem" value="${OA.h(c ? c.item : '')}" placeholder="如 迎新晚会场地与物料对接" /></div>
          <div class="field" style="grid-column:1/-1"><label>当前进展</label><textarea class="textarea" id="cProgress" placeholder="写清已到哪一步、卡在哪里">${OA.h(c ? c.progress : '')}</textarea></div>
          <div class="field"><label>下次跟进</label><input class="input" type="date" id="cNext" value="${c && c.nextFollow ? c.nextFollow : ''}" /></div>
          <div class="field"><label>关联项目</label><select class="select" id="cProj"><option value="">不关联</option>${sel(c ? c.projectId : '', b.projects.map((p) => [p.id, p.name]))}</select></div>
          <div class="field"><label>负责人</label><select class="select" id="cOwner">${sel(c ? c.ownerId : b.me.id, b.users.map((u) => [u.id, `${u.name}（${u.title || U.deptName(u.deptId)}）`]))}</select></div>
          <div class="field"><label>状态</label><select class="select" id="cStatus"><option value="doing" ${c && c.status === 'done' ? '' : 'selected'}>跟进中</option><option value="done" ${c && c.status === 'done' ? 'selected' : ''}>已完结</option></select></div>
          <div class="field" style="grid-column:1/-1"><label>备注</label><input class="input" id="cNote" value="${OA.h(c ? c.note : '')}" placeholder="注意事项、约定口径等" /></div>
        </div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="cSave">保存</button>`,
        onMount(m) {
          m.querySelector('#cSave').addEventListener('click', async () => {
            const body = {
              org: m.querySelector('#cOrg').value.trim(), person: m.querySelector('#cPerson').value.trim(),
              item: m.querySelector('#cItem').value.trim(), progress: m.querySelector('#cProgress').value.trim(),
              nextFollow: m.querySelector('#cNext').value, projectId: m.querySelector('#cProj').value || null,
              ownerId: m.querySelector('#cOwner').value, status: m.querySelector('#cStatus').value,
              note: m.querySelector('#cNote').value.trim(),
            };
            try {
              await OA.api(c ? 'PATCH' : 'POST', c ? `/api/contacts/${c.id}` : '/api/contacts', body);
              OA.closeModal(); OA.toast('对接记录已保存', 'ok'); done && done();
            } catch (e) { OA.toast(e.message, 'err'); }
          });
        },
      });
    }

    root.querySelector('[data-a="new"]').addEventListener('click', () => contactModal(null, load));
    root.querySelector('[data-a="meeting"]').addEventListener('click', () => {
      const b = OA.S.boot;
      const cand = b.users.filter((u) => b.me.level === 1 || u.deptId === b.me.deptId || u.centerId === b.me.centerId);
      OA.modal({
        title: '记录会议纪要', wide: true,
        body: `<div class="form-grid">
          <div class="field" style="grid-column:1/-1"><label>会议主题 <b style="color:var(--danger)">*</b></label><input class="input" id="mTitle" placeholder="如 秋季迎新晚会第三次筹备会" /></div>
          <div class="field"><label>日期</label><input class="input" type="date" id="mDate" value="${OA.S.boot.today}" /></div>
          <div class="field"><label>地点 / 形式</label><input class="input" id="mPlace" placeholder="如 大学生活动中心 302 / 线上" /></div>
          <div class="field"><label>关联项目</label><select class="select" id="mProj"><option value="">不关联</option>${b.projects.map((p) => `<option value="${p.id}">${OA.h(p.name)}</option>`).join('')}</select></div>
          <div class="field"><label>参会人</label><div class="chk-box" id="mAtt">${cand.map((u) => `<label class="chk"><input type="checkbox" value="${u.id}" /><span>${OA.h(u.name)}</span><span style="color:var(--faint);font-size:11px">${OA.h(u.title || '')}</span></label>`).join('')}</div></div>
          <div class="field" style="grid-column:1/-1"><label>会议结论 / 待办</label><textarea class="textarea" id="mConc" placeholder="一条一行，写清责任人与截止时间，例如：&#10;11月30日前完成迎新素材粗剪，负责人朱泽霖，三级响应"></textarea></div>
          <div class="field" style="grid-column:1/-1"><div class="ai-box"><h4>✦ AI 识别会议结论，自动生成任务</h4>
            <div class="hint">按行识别行动项、责任人、截止时间与响应等级；保存后同步到工作进度表、甘特图与看板。</div>
            <div style="display:flex;gap:8px;margin-top:8px"><button class="btn" id="mMagic">识别行动项</button><span style="font-size:11.5px;color:var(--faint);align-self:center">可勾选需要生成的任务</span></div>
            <div id="mTasks" style="margin-top:10px"></div></div></div>
        </div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="mSave">保存纪要并同步</button>`,
        onMount(m) {
          let parsed = [];
          m.querySelector('#mMagic').addEventListener('click', async () => {
            const text = m.querySelector('#mConc').value.trim();
            if (text.length < 6) return OA.toast('请先填写会议结论', 'err');
            try {
              const r = await OA.api('POST', '/api/meetings/parse', { text, projectId: m.querySelector('#mProj').value || null });
              parsed = r.items || [];
              m.querySelector('#mTasks').innerHTML = parsed.length ? parsed.map((t, i) => `<label style="display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-bottom:1px solid var(--line-soft);font-size:12px">
                <input type="checkbox" class="mTask" data-i="${i}" checked />
                <span style="flex:1"><b>${OA.h(t.title)}</b><br /><span style="color:var(--muted)">${OA.h(t.start || '待定')} → ${OA.h(t.due || '待定')}｜${OA.h((t.assignees || []).map((id) => U.userName(id)).join('、') || '未识别责任人')}｜${OA.h((U.LV[t.taskLevel] || U.LV.normal).t)}</span></span>
              </label>`).join('') : '<div class="empty">未识别到行动项，请按“事项 + 责任人 + 截止日期”分行填写</div>';
            } catch (e) { OA.toast(e.message, 'err'); }
          });
          m.querySelector('#mSave').addEventListener('click', async () => {
            const title = m.querySelector('#mTitle').value.trim();
            if (!title) return OA.toast('请填写会议主题', 'err');
            const attendees = [...m.querySelectorAll('#mAtt input:checked')].map((x) => x.value);
            const tasks = [...m.querySelectorAll('.mTask:checked')].map((x) => parsed[Number(x.dataset.i)]).filter(Boolean);
            try {
              await OA.api('POST', '/api/meetings', {
                title, date: m.querySelector('#mDate').value, place: m.querySelector('#mPlace').value.trim(),
                projectId: m.querySelector('#mProj').value || null, attendees,
                conclusion: m.querySelector('#mConc').value.trim(), tasks,
              });
              OA.closeModal(); OA.toast(tasks.length ? `纪要已保存，${tasks.length} 条任务已同步` : '会议纪要已保存', 'ok'); load();
            } catch (e) { OA.toast(e.message, 'err'); }
          });
        },
      });
    });

    load();
  };

  /* ---------------- 收集表 ---------------- */
  OA.views.forms = function (root) {
    const b = OA.S.boot;
    const me = b.me;
    const scopeName = (f) => f.scope === 'all' ? '全社' : f.scope === 'center' ? (b.org.centers.find((c) => c.id === f.centerId) || {}).name || '本中心' : U.deptName(f.deptId);

    const canCreateForm = !me.isVisitor && (b.perms || []).includes('createForm');
    root.innerHTML = `<div class="page">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <div style="font-size:13px;color:var(--muted)">自定义字段、定向发放、自动汇总；回执可导出 CSV</div>
        <div class="toolbar" style="margin-left:auto">${canCreateForm ? '<button class="btn btn-primary" data-a="new">＋ 新建收集表</button>' : '<span style="font-size:11.5px;color:var(--faint)">仅一、二级权限可创建</span>'}</div>
      </div>
      <div class="grid3" id="fmGrid"><div class="empty">加载中…</div></div>
    </div>`;

    async function load() {
      try {
        const r = await OA.api('GET', '/api/forms');
        const forms = r.forms || [];
        root.querySelector('#fmGrid').innerHTML = forms.length ? forms.map((f) => {
          const over = f.status !== 'open' || (f.deadline && b.today > f.deadline);
          return `<div class="card card-pad" style="display:flex;flex-direction:column;gap:10px">
            <div style="display:flex;align-items:flex-start;gap:8px">
              <div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:600;line-height:1.4">${OA.h(f.title)}</div>
              <div style="font-size:11.5px;color:var(--faint);margin-top:3px">${OA.h(scopeName(f))}｜${f.fields.length} 个字段${f.deadline ? `｜截止 ${f.deadline.slice(5)}` : ''}</div></div>
              <span class="tag ${over ? 'tag-todo' : 'tag-doing'}">${over ? '已截止' : '进行中'}</span>
            </div>
            <div style="font-size:12px;color:var(--muted);line-height:1.6;min-height:38px">${OA.h(f.desc || '')}</div>
            <div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted)">
              <span>已收 <b style="color:var(--navy)">${f.responseCount}</b> 份</span>
              ${f.myResponse ? '<span class="tag tag-done">已提交</span>' : '<span class="tag tag-todo">未提交</span>'}
            </div>
            <div class="toolbar" style="border-top:1px solid var(--line-soft);padding-top:10px">
              ${over ? '' : `<button class="btn btn-sm btn-primary" data-fill="${f.id}">${f.myResponse ? '修改回执' : '填写'}</button>`}
              ${f.canManage ? `<button class="btn btn-sm" data-rows="${f.id}">汇总</button><button class="btn btn-sm" data-csv="${f.id}">导出</button><button class="btn btn-sm" data-toggle="${f.id}">${f.status === 'open' ? '截止' : '重开'}</button>` : ''}
            </div>
          </div>`;
        }).join('') : '<div class="empty" style="grid-column:1/-1">暂无收集表</div>';

        root.querySelectorAll('[data-fill]').forEach((el) => el.addEventListener('click', () => {
          fillModal(forms.find((x) => x.id === el.dataset.fill));
        }));
        root.querySelectorAll('[data-rows]').forEach((el) => el.addEventListener('click', () => rowsModal(el.dataset.rows)));
        root.querySelectorAll('[data-csv]').forEach((el) => el.addEventListener('click', async () => {
          try { const res = await OA.api('GET', `/api/export/forms/${el.dataset.csv}.csv`); downloadBlob(await res.blob(), '收集表回执.csv'); } catch (e) { OA.toast(e.message, 'err'); }
        }));
        root.querySelectorAll('[data-toggle]').forEach((el) => el.addEventListener('click', async () => {
          const f = forms.find((x) => x.id === el.dataset.toggle);
          try { await OA.api('PATCH', `/api/forms/${f.id}`, { status: f.status === 'open' ? 'closed' : 'open' }); load(); OA.toast('状态已更新', 'ok'); } catch (e) { OA.toast(e.message, 'err'); }
        }));
      } catch (e) { OA.toast(e.message, 'err'); }
    }

    function inputFor(f, val) {
      const v = val == null ? '' : val;
      if (f.type === 'textarea') return `<textarea class="textarea" data-k="${f.key}" placeholder="请填写">${OA.h(v)}</textarea>`;
      if (f.type === 'select') return `<select class="select" data-k="${f.key}"><option value="">请选择</option>${(f.options || []).map((o) => `<option ${v === o ? 'selected' : ''}>${OA.h(o)}</option>`).join('')}</select>`;
      const t = f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text';
      return `<input class="input" type="${t}" data-k="${f.key}" value="${OA.h(v)}" placeholder="请填写" />`;
    }

    function fillModal(f) {
      OA.modal({
        title: f.title, wide: true,
        body: `${f.desc ? `<div class="tip" style="margin-bottom:12px">${OA.h(f.desc)}</div>` : ''}
          <div style="display:flex;flex-direction:column;gap:12px">
            ${f.fields.map((x) => `<div class="field"><label>${OA.h(x.label)}${x.required ? ' <b style="color:var(--danger)">*</b>' : ''}</label>${inputFor(x, f.myResponse && f.myResponse.answers ? f.myResponse.answers[x.key] : '')}</div>`).join('')}
          </div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="fmSubmit">提交回执</button>`,
        onMount(m) {
          m.querySelector('#fmSubmit').addEventListener('click', async () => {
            const answers = {};
            m.querySelectorAll('[data-k]').forEach((el) => { answers[el.dataset.k] = el.value; });
            const missing = f.fields.filter((x) => x.required && !String(answers[x.key] || '').trim());
            if (missing.length) return OA.toast(`请填写：${missing.map((x) => x.label).join('、')}`, 'err');
            try { await OA.api('POST', `/api/forms/${f.id}/submit`, { answers }); OA.closeModal(); OA.toast('回执已提交', 'ok'); load(); } catch (e) { OA.toast(e.message, 'err'); }
          });
        },
      });
    }

    async function rowsModal(id) {
      try {
        const f = await OA.api('GET', `/api/forms/${id}/responses`);
        OA.modal({
          title: `汇总：${f.title}`, wide: true,
          body: `<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><span style="font-size:12.5px;color:var(--muted)">共 ${f.responseCount} 份回执</span><button class="btn btn-sm" id="rowsCsv" style="margin-left:auto">导出 CSV</button></div>
            <div class="table-wrap ptable" style="max-height:420px"><table><thead><tr><th style="width:110px">提交人</th><th style="width:100px">部门</th><th style="width:120px">时间</th>${f.fields.map((x) => `<th>${OA.h(x.label)}</th>`).join('')}</tr></thead>
            <tbody>${(f.rows || []).map((r) => `<tr><td>${U.avatar(U.user(r.userId), 20)} <span style="font-size:12px;margin-left:4px">${OA.h(U.userName(r.userId))}</span></td><td>${OA.h(U.deptName(r.deptId))}</td><td style="font-size:11.5px;color:var(--muted)">${U.fmtTime(r.at)}</td>${f.fields.map((x) => `<td style="font-size:12px">${OA.h(r.answers[x.key] || '—')}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${3 + f.fields.length}"><div class="empty">还没有回执</div></td></tr>`}</tbody></table></div>`,
          footer: `<button class="btn" data-close>关闭</button>`,
          onMount(m) {
            m.querySelector('#rowsCsv').addEventListener('click', async () => {
              try { const res = await OA.api('GET', `/api/export/forms/${id}.csv`); downloadBlob(await res.blob(), '收集表回执.csv'); } catch (e) { OA.toast(e.message, 'err'); }
            });
          },
        });
      } catch (e) { OA.toast(e.message, 'err'); }
    }

    if (me.level <= 2) {
      root.querySelector('[data-a="new"]').addEventListener('click', () => {
        const b = OA.S.boot;
        const rowHTML = () => `<div class="fld-row" style="display:flex;gap:6px;align-items:center;margin-bottom:6px">
          <input class="input" data-label placeholder="字段名，如 作品名称" style="flex:1;min-width:0" />
          <select class="select" data-type style="width:96px;flex:none"><option value="text">单行文本</option><option value="textarea">多行文本</option><option value="number">数字</option><option value="date">日期</option><option value="select">单选</option></select>
          <label class="chk" style="flex:none;font-size:11.5px"><input type="checkbox" data-req />必填</label>
          <button class="btn btn-sm" data-del style="flex:none">删除</button>
        </div>`;
        OA.modal({
          title: '新建收集表', wide: true,
          body: `<div class="form-grid">
            <div class="field" style="grid-column:1/-1"><label>标题 <b style="color:var(--danger)">*</b></label><input class="input" id="nfTitle" placeholder="如 迎新晚会志愿者报名" /></div>
            <div class="field" style="grid-column:1/-1"><label>说明</label><input class="input" id="nfDesc" placeholder="一句话说明用途与填写要求" /></div>
            <div class="field"><label>发放范围</label><select class="select" id="nfScope"><option value="dept">本部门</option><option value="center">本中心</option><option value="all">全社</option></select></div>
            <div class="field"><label>截止日期</label><input class="input" type="date" id="nfDeadline" value="${b.today}" /></div>
            <div id="nfAud" style="display:grid;gap:12px;grid-column:1/-1">${OA.deptPair('nfAud', { centers: b.org.centers.filter((c) => b.me.level === 1 || c.id === (b.me.centerId || ((b.org.depts.find((d) => d.id === b.me.deptId) || {}).centerId || null))), depts: b.org.depts.filter((d) => b.me.level === 1 || d.id === b.me.deptId || (b.me.level === 2 && d.centerId === (b.me.centerId || ((b.org.depts.find((x) => x.id === b.me.deptId) || {}).centerId || null)))), centerId: b.me.centerId || '', deptId: b.me.deptId || '', centerLabel: '发放到中心', deptLabel: '发放到部门' })}</div>
            <div class="field" style="grid-column:1/-1"><label>字段设置</label>
              <div id="nfRows">${rowHTML()}</div>
              <button class="btn btn-sm" id="nfAdd" style="align-self:flex-start">＋ 添加字段</button>
              <div class="hint">选择「单选」时，在字段名后用「|」分隔选项，如：岗位意向|场务,摄影,引导</div>
            </div>
          </div>`,
          footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="nfSave">创建并发布</button>`,
          onMount(m) {
            const rows = m.querySelector('#nfRows');
            const aud = m.querySelector('#nfAud');
            const pair = OA.bindDeptPair('nfAud');
            const syncScope = () => {
              const v = m.querySelector('#nfScope').value;
              aud.style.display = v === 'all' ? 'none' : 'grid';
              aud.children[0].style.display = v === 'dept' ? 'none' : '';
              aud.children[1].style.display = v === 'dept' ? '' : 'none';
            };
            const bindDel = () => rows.querySelectorAll('[data-del]').forEach((x) => { x.onclick = () => { if (rows.children.length > 1) x.closest('.fld-row').remove(); }; });
            m.querySelector('#nfAdd').addEventListener('click', () => { rows.insertAdjacentHTML('beforeend', rowHTML()); bindDel(); });
            bindDel();
            m.querySelector('#nfScope').addEventListener('change', syncScope); syncScope();
            m.querySelector('#nfSave').addEventListener('click', async () => {
              const fields = [...rows.querySelectorAll('.fld-row')].map((r) => {
                const raw = r.querySelector('[data-label]').value.trim();
                const type = r.querySelector('[data-type]').value;
                const label = type === 'select' ? raw.split('|')[0].trim() : raw;
                const options = type === 'select' ? (raw.split('|')[1] || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [];
                return { label, type, required: r.querySelector('[data-req]').checked, options };
              }).filter((x) => x.label);
              const title = m.querySelector('#nfTitle').value.trim();
              if (!title) return OA.toast('请填写标题', 'err');
              if (!fields.length) return OA.toast('至少设置一个字段', 'err');
              try {
                await OA.api('POST', '/api/forms', {
                  title, desc: m.querySelector('#nfDesc').value.trim(), scope: m.querySelector('#nfScope').value,
                  deptId: pair.dept(), centerId: pair.center() === 'DIRECT' ? null : pair.center(), deadline: m.querySelector('#nfDeadline').value, fields,
                });
                OA.closeModal(); OA.toast('收集表已发布', 'ok'); load();
              } catch (e) { OA.toast(e.message, 'err'); }
            });
          },
        });
      });
    }

    load();
  };

})();

