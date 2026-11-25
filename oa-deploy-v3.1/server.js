'use strict';
/**
 * 话艺社 OA 协同管理系统 v3.1 — 服务端
 * Node 22 原生 HTTP；状态可落 PostgreSQL，文件可落 Cloudflare R2，未配置时回退本地。
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');
const r2 = require('./lib/r2');

const PORT = Number(process.env.PORT || 5273);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const FILE_DIR = path.join(store.DATA_DIR, 'files');
const DAY = 86400000;
const MAX_BODY = 40 * 1024 * 1024;
const REQUIRE_R2 = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true' || process.env.OA_REQUIRE_R2 === '1';

const db = () => store.get();
const now = () => store.nowIso();
const today = () => store.todayStr();
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/* ---------------- 基础工具 ---------------- */
function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function ok(res, data = {}) { json(res, 200, { ok: true, data }); }
function fail(res, code, message, extra = {}) { json(res, code, { ok: false, error: message, ...extra }); }
function ipOf(req) {
  const xf = req.headers['x-forwarded-for'];
  if (xf) return String(xf).split(',')[0].trim();
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}
function ua(req) { return String(req.headers['user-agent'] || '').slice(0, 120); }

const LABEL = {
  title: '工作计划明细', desc: '说明', location: '工作位置', start: '开始日期', due: '计划结束日期',
  progress: '完成进度', status: '完成状态', taskLevel: '任务等级', stars: '重要登记',
  remark: '备注', assignees: '责任人', projectId: '所属项目', deptId: '所属部门', milestone: '里程碑',
  locked: '编辑锁定', archived: '归档', level: '权限级别',
};
const STATUS = { todo: '未开始', doing: '进行中', paused: '已暂停', done: '已完成' };
const TLEVEL = { normal: '普通', L3: '三级响应', L2: '二级响应', L1: '一级响应' };
const LEVEL_RANK = { 1: '一级（管理员级）', 2: '二级（管理级）', 3: '三级（执行级）' };

function centerOfDept(deptId) { return (db().depts.find((d) => d.id === deptId) || {}).centerId || null; }
function userCenter(u) { return u.centerId || centerOfDept(u.deptId) || null; }
function deptName(id) { return (db().depts.find((d) => d.id === id) || {}).name || ''; }
function centerName(id) { return (db().centers.find((c) => c.id === id) || {}).name || ''; }
function userName(id) { return (db().users.find((u) => u.id === id) || {}).name || ''; }
function isChair(u) { return !!u && (u.role === 'chair' || u.id === 'U2'); }
function isOfficeDir(u) { return !!u && (u.role === 'office' || u.id === 'U3'); }
function isTop(u) { return isChair(u) || isOfficeDir(u); }
function isVisitor(u) { return !!u && (u.level === 0 || u.role === 'visitor'); }
function canDo(u, key) {
  if (!u || isVisitor(u)) return false;
  const grants = (db().settings.permGrants || {})[key] || [];
  if (grants.includes(u.id)) return true;
  if (isTop(u)) return true;
  if (key === 'publishNotice') return u.level <= 2;
  if (key === 'approveFinance') return u.level === 1 || u.role === 'center';
  if (key === 'manageFiles') return u.level <= 2;
  if (key === 'createForm' || key === 'createProject' || key === 'exportTasks') return u.level <= 2;
  if (key === 'uploadFile') return u.level <= 2;
  if (key === 'manageOrg' || key === 'viewLogs' || key === 'managePermissions') return false;
  return u.level <= 2;
}
function scopeLabel(u) {
  if (isVisitor(u)) return '访客（只读）';
  if (u.level === 1) return '全社';
  if (u.role === 'honor') return '荣誉席位';
  if (u.level === 2) return centerName(userCenter(u)) || '中心';
  return deptName(u.deptId) || '部门';
}
/** 是否在（中心/部门）范围内可见：新版全社面板对所有登录用户开放，范围仅用于编辑/下载/导出 */
function inScope(u, centerId, deptId) {
  if (!u || isVisitor(u)) return false;
  if (u.level === 1) return true;
  if (u.level === 2) {
    const c = userCenter(u);
    if (!c) return false;
    return (centerId && centerId === c) || (deptId && centerOfDept(deptId) === c);
  }
  return !!deptId && deptId === u.deptId;
}
function canSeeTask(u, t) {
  if (!u) return false;
  return true; // 一级/二级/三级与访客均可查看全社工作任务（只读边界由编辑权限控制）
}
function canEditTask(u, t) {
  if (!u || isVisitor(u)) return false;
  if (t.locked && u.level !== 1) return false;
  if (t.archived && u.level !== 1) return false;
  if (u.level === 1) return true;
  if (u.level === 2) return inScope(u, t.centerId, t.deptId);
  return false; // 三级仅查看与提交申请/报名，不直接改任务；事件子任务由责任人通过工作推进单独增加
}
function publicUser(u) {
  return {
    id: u.id, username: u.username, name: u.name, title: u.title, level: u.level, role: u.role || '',
    deptId: u.deptId, centerId: u.centerId, status: u.status, avatar: u.avatar,
    isChair: isChair(u), isOfficeDir: isOfficeDir(u), isTop: isTop(u), isVisitor: isVisitor(u),
    mustChangePassword: !!u.mustChangePassword, lastLoginAt: u.lastLoginAt || null,
  };
}
const FIELD_SCOPE = { deptId: 1, centerId: 1, title: 1, level: 1, phone: 1, email: 1 };

/* ---------------- 鉴权 ---------------- */
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', store.secret()).update(body).digest('base64url');
  return `${body}.${mac}`;
}
function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expect = crypto.createHmac('sha256', store.secret()).update(body).digest('base64url');
  if (mac.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!p || !p.uid || !p.exp || Date.now() > p.exp) return null;
  return p;
}
function authUser(req) {
  const h = String(req.headers.authorization || '');
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const p = verifyToken(m[1]);
  if (!p) return null;
  const u = db().users.find((x) => x.id === p.uid);
  if (!u || u.status !== 'active') return null;
  return u;
}

/* ---------------- 日志 ---------------- */
function addLog(user, action, targetType, target, changes, reason) {
  const row = {
    id: store.nextId('logs', 'L'), at: now(),
    userId: user ? user.id : 'system', userName: user ? user.name : '系统',
    action, targetType, targetId: target ? (target.id || '') : '',
    targetName: target ? (target.name || target.title || target.username || '') : '',
    changes: changes || [], reason: reason || '', ip: user ? user.ip || '' : '',
  };
  db().logs.unshift(row);
  if (db().logs.length > 30000) db().logs.length = 30000;
  store.save();
  return row;
}
function denyLog(req, user, where, detail) {
  addLog({ ...(user || {}), name: user ? user.name : '匿名', id: user ? user.id : 'anon', ip: ipOf(req) },
    'deny', 'permission', { id: '', name: where }, [], detail);
}

/* ---------------- 通知 / 提醒 ---------------- */
function pushNotice(toIds, title, body, kind, refId) {
  const at = now();
  for (const toId of [...new Set(toIds)].filter(Boolean)) {
    db().notifications.unshift({ id: store.nextId('notifications', 'M'), toId, title, body, kind: kind || 'task', refId: refId || '', at, read: false });
  }
  if (db().notifications.length > 800) db().notifications.length = 800;
  store.save();
}
function centerChairIds(centerId) {
  return db().users.filter((u) => u.status === 'active' && u.role === 'center' && u.centerId === centerId && !u.deptId).map((u) => u.id);
}
function ccTargets(a, extra = []) {
  const ids = ['U2', 'U3', ...extra];
  const au = db().users.find((x) => x.id === a.applicantId);
  if (au) ids.push(...centerChairIds(userCenter(au)));
  if (a.centerId) ids.push(...centerChairIds(a.centerId));
  return [...new Set(ids)].filter((id) => id !== a.applicantId);
}
function notifyCC(a, title, body) {
  const ids = ccTargets(a);
  if (ids.length) pushNotice(ids, title, body, 'approval-cc', a.id);
}
function level1Ids() { return db().users.filter((u) => u.level === 1 && u.status === 'active').map((u) => u.id); }
function deptHeadIds(deptId) {
  const ids = db().users.filter((u) => u.deptId === deptId && u.level <= 2).map((u) => u.id);
  const c = centerOfDept(deptId);
  if (c) ids.push(...db().users.filter((u) => u.centerId === c && u.level === 2).map((u) => u.id));
  return ids;
}
function daysBetween(a, b) {
  const p = String(a).slice(0, 10).split('-').map(Number);
  const q = String(b).slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / DAY - Date.UTC(q[0], q[1] - 1, q[2]) / DAY);
}
function remindersFor(u) {
  const out = [];
  if (isVisitor(u)) return out;
  const advance = Number(db().settings.advanceDays || 1);
  const nowDay = today();
  for (const t of db().tasks) {
    if (!canSeeTask(u, t) || t.status === 'done' || t.archived) continue;
    const left = daysBetween(t.due, nowDay);
    if (left < 0) out.push({ kind: 'overdue', taskId: t.id, title: t.title, text: `已逾期 ${-left} 天`, level: t.taskLevel });
    else if (left <= advance) out.push({ kind: 'soon', taskId: t.id, title: t.title, text: left === 0 ? '今天截止' : `剩 ${left} 天`, level: t.taskLevel });
  }
  return out.slice(0, 12);
}

/* ---------------- 路由表 ---------------- */
const api = {};
function route(method, pattern, handler) { api[`${method} ${pattern}`] = handler; }

/* ---- 登录 / 注册 ---- */
route('GET', '/api/public/org', async (req, res) => {
  ok(res, { centers: db().centers, depts: db().depts });
});

route('GET', '/api/health', async (req, res) => {
  ok(res, {
    status: 'ok',
    version: '3.1',
    uptime: Math.round(process.uptime()),
    store: store.DATABASE_URL ? 'postgres' : 'json',
    r2: { enabled: r2.status().enabled, bucket: r2.status().bucket, publicBase: r2.status().publicBase, required: REQUIRE_R2 },
    at: now(),
  });
});

route('POST', '/api/auth/login', async (req, res, ctx) => {
  const { username, password } = ctx.body || {};
  const u = db().users.find((x) => x.username === String(username || '').trim().toLowerCase());
  if (!u || !store.verifyPassword(password, u.password)) {
    if (u) u.failedAt = now();
    addLog({ id: u ? u.id : 'anon', name: u ? u.name : `未知(${username})`, ip: ipOf(req) }, 'login_failed', 'user', u || { id: '', name: String(username || '') }, [], '账号或密码错误');
    return fail(res, 401, '账号或密码不正确');
  }
  if (u.status !== 'active') return fail(res, 403, '账号已被停用，请联系办公室');
  u.lastLoginAt = now();
  addLog({ ...u, ip: ipOf(req) }, 'login', 'user', u, [], `登录成功（${ua(req)}）`);
  store.save();
  ok(res, { token: sign({ uid: u.id, exp: Date.now() + 7 * DAY }), user: publicUser(u) });
});

route('POST', '/api/auth/password', async (req, res, ctx) => {
  const u = ctx.user;
  const { oldPassword, newPassword } = ctx.body || {};
  if (!store.verifyPassword(oldPassword, u.password)) { denyLog(req, u, '修改密码', '旧密码错误'); return fail(res, 400, '原密码不正确'); }
  const np = String(newPassword || '');
  if (np.length < 8 || !/[A-Za-z]/.test(np) || !/\d/.test(np)) return fail(res, 400, '新密码至少 8 位，且需同时包含字母和数字');
  u.password = store.hashPassword(np);
  u.mustChangePassword = false;
  addLog({ ...u, ip: ipOf(req) }, 'password_change', 'user', u, [], '修改登录密码');
  ok(res, { changed: true });
});

route('POST', '/api/register', async (req, res, ctx) => {
  const b = ctx.body || {};
  const name = String(b.name || '').trim();
  const deptId = String(b.deptId || '');
  const centerId = String(b.centerId || '');
  if (!name || name.length > 20) return fail(res, 400, '请填写姓名（20 字以内）');
  const dept = db().depts.find((d) => d.id === deptId);
  if (!dept) return fail(res, 400, '请选择申请加入的部门');
  if (centerId && centerId !== 'DIRECT' && dept.centerId !== centerId) return fail(res, 400, '部门与所属中心不匹配，请重新选择');
  if (!String(b.phone || '').trim() && !String(b.email || '').trim()) return fail(res, 400, '手机号与邮箱至少填一项');
  if (db().regReqs.some((r) => r.name === name && r.status === 'pending')) return fail(res, 400, '该姓名已有待审批的申请，请等待通知');
  const row = {
    id: store.nextId('regReqs', 'R'), name, phone: String(b.phone || '').trim(), email: String(b.email || '').trim(),
    deptId, centerId: dept.centerId || null, note: String(b.note || '').slice(0, 200), invite: String(b.invite || '').trim(),
    at: now(), status: 'pending',
  };
  db().regReqs.unshift(row);
  addLog({ id: 'anon', name: `${name}（注册申请）`, ip: ipOf(req) }, 'register', 'user', { id: row.id, name }, [{ field: 'deptId', label: '申请部门', old: '', new: deptName(deptId) }], row.note);
  ok(res, { id: row.id });
});

/* ---- 数据快照 ---- */
route('GET', '/api/bootstrap', async (req, res, ctx) => {
  const u = ctx.user;
  const d = db();
  const visibleTasks = d.tasks.filter((t) => canSeeTask(u, t));
  const visibleFiles = d.files.filter((f) => canSeeFile(u, f));
  const canApproveForms = d.approvals.filter((a) => currentStepApprover(u, a));
  const myForms = d.approvals.filter((a) => a.applicantId === u.id);
  const notices = d.notices.filter((n) => canSeeNotice(u, n)).sort(noticeSort);
  const perms = ['publishNotice', 'approveFinance', 'manageOrg', 'manageFiles', 'viewLogs', 'managePermissions', 'createProject', 'createForm', 'exportTasks', 'uploadFile'].filter((k) => canDo(u, k));
  ok(res, {
    system: d.settings,
    today: today(),
    me: publicUser(u),
    scope: scopeLabel(u),
    committee: (d.committee || []).flatMap((r) => {
      const role = /主席/.test(r.role || '') ? 'chair' : /秘书长/.test(r.role || '') ? 'secretary' : /常委/.test(r.role || '') ? 'standing' : 'member';
      const ids = r.userIds || (r.userId ? [r.userId] : null) || [];
      const title = String(r.role || '').replace(/^[^（）]*（(.*)）$/, '$1');
      return ids.map((id) => {
        const person = d.users.find((x) => x.id === id) || {};
        const center = d.centers.find((c) => c.id === person.centerId);
        return { role, userId: id, title: role === 'member' && center ? `${center.name}主任` : title };
      });
    }),
    org: { centers: d.centers, depts: d.depts, groups: d.groups },
    users: d.users.filter((x) => (u.level === 1 ? true : x.status !== 'disabled')).map(publicUser),
    projects: d.projects,
    tasks: visibleTasks,
    deps: d.deps.filter((x) => visibleTasks.some((t) => t.id === x.taskId) && visibleTasks.some((t) => t.id === x.predId)),
    weekly: d.weekly,
    weeklyReport: d.weeklyReport || null,
    notices,
    files: visibleFiles.map((f) => ({ id: f.id, name: f.name, folder: f.folder, deptId: f.deptId, projectId: f.projectId, visibility: f.visibility, viewLevel: f.viewLevel, downloadLevel: f.downloadLevel, archived: !!f.archived, size: f.size, ext: f.ext, uploaderId: f.uploaderId, at: f.at, downloadCount: f.downloadCount, canDownload: canDownloadFile(u, f) })),
    approvals: u.level === 0 ? [] : [...myForms, ...canApproveForms.filter((a) => a.applicantId !== u.id)],
    myApprovals: u.level === 0 ? [] : myForms,
    todoApprovals: u.level === 0 ? [] : canApproveForms.filter((a) => a.applicantId !== u.id),
    notifications: u.level === 0 ? [] : d.notifications.filter((m) => m.toId === u.id).slice(0, 60),
    reminders: remindersFor(u),
    aiPending: u.level === 1 ? d.aiPending : d.aiPending.filter((a) => a.fromId === u.id),
    regReqs: u.level === 1 && canDo(u, 'manageOrg') ? d.regReqs : [],
    unreadLogs: canDo(u, 'viewLogs') ? d.logs.filter((l) => (!u.logsReadAt || l.at > u.logsReadAt) && !['login', 'deny'].includes(l.action)).length : 0,
    unreadNotices: notices.filter((n) => n.requireAck !== false && !(n.reads || []).includes(u.id)).length,
    perms,
    stats: statsFor(u),
  });
});

function statsFor(u) {
  const d = db();
  const tasks = d.tasks.filter((t) => canSeeTask(u, t) && !t.archived);
  const done = tasks.filter((t) => t.status === 'done').length;
  const doing = tasks.filter((t) => t.status === 'doing').length;
  const todo = tasks.filter((t) => t.status === 'todo').length;
  const paused = tasks.filter((t) => t.status === 'paused').length;
  const overdue = tasks.filter((t) => t.status !== 'done' && t.due < today()).length;
  const l1 = tasks.filter((t) => t.taskLevel === 'L1' && t.status !== 'done').length;
  const projects = d.projects.filter((p) => !p.archived);
  const budget = projects.reduce((s, p) => s + (Number(p.budget) || 0), 0);
  const spent = projects.reduce((s, p) => s + (Number(p.spent) || 0), 0);
  const byCenter = [{ id: 'D0', name: '办公室', office: true }, ...d.centers].map((c) => {
    const list = tasks.filter((t) => (c.office ? t.deptId === 'D0' : t.centerId === c.id));
    const dn = list.filter((t) => t.status === 'done').length;
    return { id: c.id, name: c.name, total: list.length, done: dn, pct: list.length ? Math.round((dn / list.length) * 100) : 0 };
  }).filter((x) => x.total > 0);
  const load = {};
  for (const t of tasks) for (const uid of t.assignees || []) load[uid] = (load[uid] || 0) + (t.status === 'done' ? 0 : 1);
  const members = Object.entries(load).map(([uid, n]) => ({ id: uid, name: userName(uid), count: n })).sort((a, b) => b.count - a.count).slice(0, 8);
  const pendingApprovals = d.approvals.filter((a) => currentStepApprover(u, a)).length;
  return { total: tasks.length, done, doing, todo, paused, overdue, l1, projects: projects.length, budget, spent, byCenter, members, pendingApprovals, completion: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
}

function canSeeNotice(u, n) {
  if (isVisitor(u)) return n.public !== false && (n.scope === 'all');
  if (u.level === 1) return true;
  if (n.scope === 'all') return true;
  if (n.scope === 'center') return inScope(u, n.centerId, null);
  return inScope(u, null, n.deptId);
}
function canSeeFile(u, f) {
  if (isVisitor(u) || !u) return false;
  if (f.archived) return u.level === 1;
  const v = f.viewLevel || 'all';
  if (v === 'level1') return u.level === 1;
  if (v === 'all') return true;
  if (v === 'center') return u.level <= 2 && userCenter(u) === centerOfDept(f.deptId);
  if (v === 'dept') return f.deptId === u.deptId || (u.level === 2 && userCenter(u) === centerOfDept(f.deptId));
  return false;
}
function canDownloadFile(u, f) {
  if (!canSeeFile(u, f) || isVisitor(u)) return false;
  const d = f.downloadLevel || 'all';
  if (u.level === 1) return true;
  if (d === 'level1') return false;
  if (d === 'center') return u.level <= 2 && userCenter(u) === centerOfDept(f.deptId);
  if (d === 'dept') return f.deptId === u.deptId;
  return true;
}
function noticeSort(a, b) {
  if (a.section === 'finance' && b.section !== 'finance') return 1;
  if (b.section === 'finance' && a.section !== 'finance') return -1;
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
  return String(b.at || '').localeCompare(String(a.at || ''));
}

/* ---- 任务（工作进度填报表数据源） ---- */
function buildTask(u, b) {
  if (isVisitor(u)) return { errs: ['访客只能查看，不能登记任务'] };
  const errs = [];
  const title = String(b.title || '').trim();
  if (!title) errs.push('工作计划明细');
  const assignees = Array.isArray(b.assignees) ? b.assignees.filter((id) => db().users.some((x) => x.id === id)) : [];
  if (!assignees.length) errs.push('责任人');
  const start = String(b.start || '');
  const due = String(b.due || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) errs.push('开始日期');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) errs.push('计划结束日期');
  if (start && due && start > due) errs.push('结束日期不能早于开始');
  if (!TLEVEL[b.taskLevel]) errs.push('任务等级');
  if (errs.length) return { errs };
  const deptId = String(b.deptId || u.deptId || 'D1');
  if (!db().depts.some((d) => d.id === deptId)) return { errs: ['所属部门'] };
  if (!inScope(u, null, deptId) && u.level !== 1 && !b.meetingSource) return { errs: ['越权：只能为本人所在部门登记任务'] };
  return {
    task: {
      id: store.nextId('tasks', 'T'), projectId: b.projectId || null, deptId, centerId: centerOfDept(deptId),
      title, desc: String(b.desc || ''), location: String(b.location || ''),
      start, due, progress: Math.max(0, Math.min(100, Number(b.progress) || 0)),
      status: STATUS[b.status] ? b.status : 'todo',
      taskLevel: b.taskLevel, stars: Math.max(1, Math.min(5, Number(b.stars) || 2)),
      remark: String(b.remark || ''), assignees, assigneeId: assignees[0],
      milestone: !!b.milestone, locked: false, archived: false,
      createdBy: u.id, updatedBy: u.id, createdAt: now(), updatedAt: now(),
      aiSource: !!b.aiSource,
    },
  };
}
function taskSideEffects(u, t, isNew) {
  const body = `${t.title}｜${t.start} → ${t.due}｜${TLEVEL[t.taskLevel]}`;
  pushNotice(t.assignees, isNew ? '你有一个新任务' : '任务已更新', `${body}${t.remark ? `｜${t.remark}` : ''}`, 'task', t.id);
  if (t.taskLevel === 'L1') {
    pushNotice(level1Ids(), '一级响应任务', `${t.title}（责任人：${t.assignees.map(userName).join('、')}）`, 'task-l1', t.id);
  }
  if (u.level === 2 && !t.assignees.includes(u.id)) { /* 中心主任已知会 */ }
  store.save();
}

route('POST', '/api/tasks', async (req, res, ctx) => {
  const u = ctx.user;
  const b = ctx.body || {};
  if (u.level === 3 && !b.projectId) return fail(res, 403, '三级权限仅可为所属事件增加子任务');
  const { task, errs } = buildTask(u, b);
  if (errs) return fail(res, 400, `请补全：${errs.join('、')}`, { fields: errs });
  db().tasks.push(task);
  if (Array.isArray(b.predIds)) for (const pid of b.predIds) if (db().tasks.some((x) => x.id === pid)) db().deps.push({ id: store.nextId('deps', 'DP'), taskId: task.id, predId: pid });
  addLog({ ...u, ip: ipOf(req) }, 'create', 'task', task, [{ field: 'title', label: LABEL.title, old: '', new: task.title }], b.reason || '工作进度填报表登记');
  taskSideEffects(u, task, true);
  ok(res, task);
});

route('PATCH', '/api/tasks/:id', async (req, res, ctx) => {
  const u = ctx.user;
  const t = db().tasks.find((x) => x.id === ctx.params.id);
  if (!t) return fail(res, 404, '任务不存在');
  if (!canSeeTask(u, t)) { denyLog(req, u, '编辑任务', `越权访问 ${t.id}`); return fail(res, 403, '你无权查看该任务'); }
  if (!canEditTask(u, t)) { denyLog(req, u, '编辑任务', `无编辑权限 ${t.id}`); return fail(res, 403, t.locked ? '该任务已完成并锁定，需上级解锁' : '你没有该任务的编辑权限'); }
  const b = ctx.body || {};
  const draft = { ...t };
  const changes = [];
  const set = (f, v) => { if (JSON.stringify(draft[f]) === JSON.stringify(v)) return; changes.push({ field: f, label: LABEL[f] || f, old: draft[f], new: v }); draft[f] = v; };

  if (b.title != null) { const v = String(b.title).trim(); if (!v) return fail(res, 400, '工作计划明细不能为空'); set('title', v); }
  if (b.desc != null) set('desc', String(b.desc));
  if (b.location != null) set('location', String(b.location));
  if (b.start != null) set('start', String(b.start));
  if (b.due != null) set('due', String(b.due));
  if (b.start || b.due) {
    const s = draft.start, e = draft.due;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e)) return fail(res, 400, '日期格式不正确');
    if (s > e) return fail(res, 400, '计划结束日期不能早于开始日期');
  }
  if (b.progress != null) set('progress', Math.max(0, Math.min(100, Number(b.progress) || 0)));
  if (b.status != null) { if (!STATUS[b.status]) return fail(res, 400, '完成状态不合法'); set('status', b.status); if (b.status === 'done') set('progress', 100); }
  if (b.taskLevel != null) { if (!TLEVEL[b.taskLevel]) return fail(res, 400, '任务等级不合法'); set('taskLevel', b.taskLevel); }
  if (b.stars != null) set('stars', Math.max(1, Math.min(5, Number(b.stars) || 1)));
  if (b.remark != null) set('remark', String(b.remark));
  if (b.projectId !== undefined) set('projectId', b.projectId || null);
  if (b.deptId != null) {
    if (!db().depts.some((d) => d.id === b.deptId)) return fail(res, 400, '部门不存在');
    if (u.level !== 1 && b.deptId !== t.deptId) return fail(res, 403, '不能把任务调到其他部门');
    set('deptId', b.deptId); set('centerId', centerOfDept(b.deptId));
  }
  if (Array.isArray(b.assignees)) {
    const ids = b.assignees.filter((id) => db().users.some((x) => x.id === id));
    if (!ids.length) return fail(res, 400, '责任人不能为空');
    set('assignees', ids); set('assigneeId', ids[0]);
  }
  if (b.milestone != null) set('milestone', !!b.milestone);
  if (b.locked != null) {
    if (u.level !== 1) return fail(res, 403, '只有一级权限可以锁定/解锁任务');
    set('locked', !!b.locked);
  }
  if (b.archived != null) { if (u.level !== 1) return fail(res, 403, '只有一级权限可以归档任务'); set('archived', !!b.archived); }
  if (Array.isArray(b.predIds)) {
    db().deps = db().deps.filter((d) => d.taskId !== t.id);
    for (const pid of b.predIds) if (pid !== t.id && db().tasks.some((x) => x.id === pid)) db().deps.push({ id: store.nextId('deps', 'DP'), taskId: t.id, predId: pid });
  }
  if (!changes.length) return ok(res, { ...t, unchanged: true });
  const keyChanged = changes.some((c) => ['start', 'due', 'taskLevel', 'assignees', 'title'].includes(c.field));
  if (keyChanged && u.level === 3 && !String(b.reason || '').trim()) return fail(res, 428, '修改关键字段（计划、日期、责任人、等级）请填写说明');
  Object.assign(t, draft);
  t.updatedAt = now(); t.updatedBy = u.id;
  addLog({ ...u, ip: ipOf(req) }, 'update', 'task', t, changes, b.reason || '');
  taskSideEffects(u, t, false);
  ok(res, t);
});

/* ---- 每周重点工作：办公室填全社重点；各中心主任填中心周工作表 ---- */
route('POST', '/api/weekly', async (req, res, ctx) => {
  const u = ctx.user;
  const { month, centerId, data } = ctx.body || {};
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return fail(res, 400, '月份格式不正确');
  const d = db();
  if (d.weekly.month !== month) d.weekly.month = month;
  if (centerId) {
    if (!(u.role === 'center' || u.level === 1 || isTop(u))) return fail(res, 403, '中心周工作表由中心主任填写');
    if (u.role === 'center' && userCenter(u) !== centerId) return fail(res, 403, '只能填写本中心周工作表');
    d.weekly.byCenter = d.weekly.byCenter || {};
    d.weekly.byCenter[centerId] = { ...(d.weekly.byCenter[centerId] || {}), ...(data || {}) };
    addLog({ ...u, ip: ipOf(req) }, 'update', 'weekly', { id: centerId, name: `${centerName(centerId)}周工作表` }, [], `更新 ${month} 中心周工作表`);
  } else {
    if (!(isTop(u) || u.role === 'deputy')) return fail(res, 403, '全社每周重点由办公室填写');
    if (!d.weekly.byDept) d.weekly.byDept = {};
    d.weekly.byDept.D0 = { ...(d.weekly.byDept.D0 || {}), ...(data || {}) };
    addLog({ ...u, ip: ipOf(req) }, 'update', 'weekly', { id: 'D0', name: '办公室每周重点工作' }, [], `更新 ${month} 全社每周重点`);
  }
  store.save();
  ok(res, d.weekly);
});

/* ---- 项目 ---- */
route('POST', '/api/projects', async (req, res, ctx) => {
  const u = ctx.user;
  if (!canDo(u, 'createProject')) return fail(res, 403, '你没有新建事件/项目的权限');
  const b = ctx.body || {};
  const name = String(b.name || '').trim();
  if (!name) return fail(res, 400, '项目名称不能为空');
  const deptId = String(b.deptId || u.deptId || 'D1');
  if (u.level !== 1 && !inScope(u, null, deptId) && b.groupId == null) return fail(res, 403, '只能在本中心范围内创建项目，或指定独立项目组');
  const p = {
    id: store.nextId('projects', 'P'), name, deptId, centerId: centerOfDept(deptId), groupId: b.groupId || null,
    ownerId: b.ownerId || u.id, type: b.type || 'shoot', template: b.template || [], start: b.start || today(), due: b.due || today(),
    budget: Number(b.budget) || 0, spent: 0, tags: b.tags || [], status: 'doing', desc: String(b.desc || ''),
    signups: [], visibility: 'all', createdAt: now(), createdBy: u.id,
  };
  db().projects.push(p);
  addLog({ ...u, ip: ipOf(req) }, 'create', 'project', p, [{ field: 'name', label: '事件名称', old: '', new: name }], '新建事件/项目');
  ok(res, p);
});
route('PATCH', '/api/projects/:id', async (req, res, ctx) => {
  const u = ctx.user;
  const p = db().projects.find((x) => x.id === ctx.params.id);
  if (!p) return fail(res, 404, '项目不存在');
  if (u.level === 3 && p.ownerId !== u.id) { denyLog(req, u, '修改项目', `越权 ${p.id}`); return fail(res, 403, '你无权修改该项目'); }
  if (u.level !== 1 && u.level !== 3 && !inScope(u, p.centerId, p.deptId)) { denyLog(req, u, '修改项目', `越权 ${p.id}`); return fail(res, 403, '你无权修改该项目'); }
  const b = ctx.body || {};
  for (const f of ['name', 'ownerId', 'start', 'due', 'budget', 'status', 'desc', 'groupId', 'deptId']) if (b[f] != null) p[f] = b[f];
  if (b.deptId) p.centerId = centerOfDept(b.deptId);
  p.signups = p.signups || [];
  addLog({ ...u, ip: ipOf(req) }, 'update', 'project', p, [], '修改事件/项目信息');
  ok(res, p);
});

/* ---- 事件报名 / 退出报名 ---- */
route('POST', '/api/projects/:id/signup', async (req, res, ctx) => {
  const u = ctx.user;
  if (isVisitor(u)) return fail(res, 403, '访客不能报名');
  const p = db().projects.find((x) => x.id === ctx.params.id);
  if (!p) return fail(res, 404, '事件不存在');
  p.signups = p.signups || [];
  const old = p.signups.find((s) => s.userId === u.id && ['pending', 'approved'].includes(s.status));
  if (old) return fail(res, 400, old.status === 'approved' ? '你已报名该事件' : '报名正在审批中');
  const b = ctx.body || {};
  const role = String(b.role || '参与成员').slice(0, 30);
  const note = String(b.note || '').slice(0, 200);
  const sg = { id: store.nextId('signups', 'SG'), userId: u.id, role, note, at: now(), status: 'pending', projectId: p.id };
  p.signups.push(sg);
  const a = {
    id: store.nextId('approvals', 'A'), type: 'signup', title: `报名申请（${p.name}·${role}）`,
    applicantId: u.id, deptId: u.deptId || null, centerId: userCenter(u), projectId: p.id,
    fields: { 活动: p.name, 报名角色: role, 联系方式: b.contact || '', 备注: note },
    amount: 0, steps: [{ byId: p.ownerId, role: 'owner', status: 'pending' }], status: 'pending', createdAt: now(),
    trail: [{ byId: u.id, at: now(), action: 'submit', note: '报名参加' }], signupId: sg.id,
  };
  db().approvals.unshift(a);
  addLog({ ...u, ip: ipOf(req) }, 'create', 'signup', { id: sg.id, name: `${p.name}｜${role}` }, [], '提交事件报名');
  notifyCC(a, '事件报名待审批', `${u.name} 报名「${p.name}」（${role}），责任人 ${userName(p.ownerId)} 审批，办公室与主席抄送。`);
  pushNotice([p.ownerId], '请审批事件报名', `${u.name} 申请参与「${p.name}」，角色：${role}`, 'signup', a.id);
  store.save();
  ok(res, { signup: sg, approval: a });
});
route('POST', '/api/projects/:id/withdraw', async (req, res, ctx) => {
  const u = ctx.user;
  const p = db().projects.find((x) => x.id === ctx.params.id);
  if (!p) return fail(res, 404, '事件不存在');
  const sg = (p.signups || []).find((s) => s.userId === u.id && s.status === 'approved');
  if (!sg) return fail(res, 400, '你没有已通过的报名');
  const a = {
    id: store.nextId('approvals', 'A'), type: 'signup_withdraw', title: `退出报名（${p.name}）`,
    applicantId: u.id, deptId: u.deptId || null, centerId: userCenter(u), projectId: p.id,
    fields: { 活动: p.name, 原因: String((ctx.body || {}).reason || '个人安排冲突') },
    amount: 0, steps: [{ byId: 'U3', role: 'office', status: 'pending' }], status: 'pending', createdAt: now(),
    trail: [{ byId: u.id, at: now(), action: 'submit', note: '申请退出报名' }], signupId: sg.id,
  };
  db().approvals.unshift(a);
  addLog({ ...u, ip: ipOf(req) }, 'create', 'signup', { id: sg.id, name: `${p.name}｜退出` }, [], '申请退出事件报名');
  pushNotice(['U3'], '退出报名待办公室审批', `${u.name} 申请退出「${p.name}」`, 'signup', a.id);
  notifyCC(a, '退出报名待审批', `${u.name} 申请退出「${p.name}」，需办公室审批。`);
  store.save();
  ok(res, a);
});

/* ---- 通知 ---- */
route('POST', '/api/notices', async (req, res, ctx) => {
  const u = ctx.user;
  const b = ctx.body || {};
  if (!canDo(u, 'publishNotice')) return fail(res, 403, '你没有发布通知的权限（仅一、二级）');
  const title = String(b.title || '').trim();
  const body = String(b.body || '').trim();
  if (!title || !body) return fail(res, 400, '标题与正文都要填写');
  const scope = b.scope === 'center' || b.scope === 'dept' ? b.scope : 'all';
  if (scope === 'all' && u.level > 1) return fail(res, 403, '全社通知仅一级权限可发布');
  const centerId = scope === 'center' ? (b.centerId || userCenter(u)) : null;
  const deptId = scope === 'dept' ? String(b.deptId || u.deptId) : null;
  if (scope === 'dept' && !db().depts.some((d) => d.id === deptId)) return fail(res, 400, '请选择部门');
  if (scope === 'dept' && u.level > 2 && !canDo(u, 'publishNotice')) return fail(res, 403, '只能发布本部门通知');
  if (scope === 'dept' && u.level === 2 && userCenter(u) !== centerOfDept(deptId)) return fail(res, 403, '只能在本中心发布通知');
  if (scope === 'center' && u.level === 2 && centerId !== userCenter(u)) return fail(res, 403, '只能在本中心发布通知');
  const n = {
    id: store.nextId('notices', 'N'), title, body, scope, centerId, deptId, fromId: u.id, at: now(),
    pinned: u.level === 1 ? !!b.pinned : false, requireAck: !!b.requireAck, reads: [], section: 'general',
    public: b.public === false ? false : true,
  };
  db().notices.unshift(n);
  addLog({ ...u, ip: ipOf(req) }, 'create', 'notice', n, [{ field: 'title', label: '通知标题', old: '', new: title }], '发布通知');
  const audience = db().users.filter((x) => x.status === 'active' && !isVisitor(x) && canSeeNotice(x, n)).map((x) => x.id);
  pushNotice(audience, '新通知：' + title, body.slice(0, 80), 'notice', n.id);
  const extra = (Array.isArray(b.pushUsers) ? b.pushUsers : []).filter((id) => db().users.some((x) => x.id === id) && !isVisitor(db().users.find((x) => x.id === id)) && !audience.includes(id));
  if (extra.length) pushNotice(extra, '定向通知：' + title, body.slice(0, 80), 'notice', n.id);
  store.save();
  ok(res, n);
});
route('PATCH', '/api/notices/:id', async (req, res, ctx) => {
  const u = ctx.user;
  const n = db().notices.find((x) => x.id === ctx.params.id);
  if (!n) return fail(res, 404, '通知不存在');
  if (!(canDo(u, 'publishNotice') && (u.level === 1 || n.fromId === u.id || isTop(u)))) return fail(res, 403, '你无权修改该通知');
  const b = ctx.body || {};
  const changes = [];
  if (b.pinned != null && u.level === 1) { changes.push({ field: 'pinned', label: '置顶', old: n.pinned, new: !!b.pinned }); n.pinned = !!b.pinned; }
  if (b.scope && ['all', 'center', 'dept'].includes(b.scope)) {
    if (b.scope === 'all' && u.level > 1) return fail(res, 403, '全社通知仅一级权限可调整');
    if (b.scope !== 'all' && u.level !== 1 && n.fromId !== u.id && !isTop(u)) return fail(res, 403, '只能调整自己发布的通知范围');
    changes.push({ field: 'scope', label: '发放范围', old: n.scope, new: b.scope });
    n.scope = b.scope;
    n.centerId = b.scope === 'center' ? (b.centerId || n.centerId || userCenter(u)) : null;
    n.deptId = b.scope === 'dept' ? String(b.deptId || n.deptId) : null;
  }
  if (b.title) { changes.push({ field: 'title', label: '标题', old: n.title, new: String(b.title) }); n.title = String(b.title); }
  if (b.body) { changes.push({ field: 'body', label: '正文', old: n.body.slice(0, 30), new: String(b.body).slice(0, 30) }); n.body = String(b.body); }
  if (!changes.length && !b.pushUsers) return ok(res, n);
  addLog({ ...u, ip: ipOf(req) }, 'update', 'notice', n, changes, '调整通知');
  const rangeChanged = changes.some((c) => c.field === 'scope' || c.field === 'body');
  const audience = rangeChanged ? db().users.filter((x) => x.status === 'active' && !isVisitor(x) && canSeeNotice(x, n)).map((x) => x.id) : [];
  if (audience.length) pushNotice(audience, '通知范围已更新：' + n.title, String(n.body || '').slice(0, 80), 'notice', n.id);
  const extra = (Array.isArray(b.pushUsers) ? b.pushUsers : []).filter((id) => db().users.some((x) => x.id === id) && !isVisitor(db().users.find((x) => x.id === id)) && !audience.includes(id));
  if (extra.length) pushNotice(extra, '定向提醒：' + n.title, String(n.body || '').slice(0, 80), 'notice', n.id);
  store.save();
  ok(res, n);
});
route('POST', '/api/notices/:id/read', async (req, res, ctx) => {
  const u = ctx.user;
  const n = db().notices.find((x) => x.id === ctx.params.id);
  if (!n) return fail(res, 404, '通知不存在');
  if (!n.reads.includes(u.id)) n.reads.push(u.id);
  store.save();
  ok(res, { reads: n.reads });
});

/* ---- 审批 ---- */
const FORM_TYPES = {
  leave: { name: '请假申请', fields: ['请假类型', '起止时间', '事由'] },
  expense: { name: '经费报销', fields: ['报销事由', '金额明细', '有无发票'], finance: true },
  payment: { name: '用款申请', fields: ['用款用途', '收款方', '预计支出'], finance: true },
  equipment: { name: '设备申请', fields: ['设备名称', '设备内容', '责任人', '活动', '日期', '地点'] },
  signup: { name: '报名申请', fields: ['活动', '报名角色', '联系方式'] },
  other: { name: '其他申请', fields: [] },
  dept_change: { name: '部门变更申请', fields: ['目标中心', '目标部门', '变更理由'] },
  signup_withdraw: { name: '退出报名申请', fields: ['活动', '原因'] },
};
function financeSteps(applicant) {
  const chairs = db().users.filter((u) => u.role === 'center' && u.centerId && !u.deptId && u.status === 'active').map((u) => u.id);
  const ids = ['U2', 'U3', ...chairs].filter((id) => id !== applicant.id);
  return ids.map((id) => ({ byId: id, role: id === 'U2' ? 'chair' : id === 'U3' ? 'office' : 'center', status: 'pending' }));
}
function stepsFor(u, type, amount) {
  if (isVisitor(u)) return [];
  if (FORM_TYPES[type] && FORM_TYPES[type].finance) return financeSteps(u);
  if (type === 'dept_change' || type === 'signup_withdraw') return [{ byId: 'U3', role: 'office', status: 'pending' }];
  if (type === 'leave') return [{ byId: centerChairIds(userCenter(u))[0] || 'U2', role: 'center', status: 'pending' }, { byId: 'U3', role: 'office', status: 'pending' }];
  if (u.level === 1) return [{ byId: 'U2', role: 'chair', status: 'pending' }].filter((s) => s.byId !== u.id).concat([{ byId: 'U3', role: 'office', status: 'pending' }]).filter((s) => s.byId !== u.id);
  const centerChair = centerChairIds(userCenter(u))[0] || 'U2';
  if (type === 'equipment') return [{ byId: centerChair, role: 'center', status: 'pending' }];
  return [{ byId: centerChair, role: 'center', status: 'pending' }];
}
function currentStep(a) {
  const i = a.steps.findIndex((s) => s.status === 'pending');
  return i < 0 ? null : { index: i, ...a.steps[i] };
}
function currentStepApprover(u, a) {
  if (!a || a.status !== 'pending') return false;
  if (a.applicantId === u.id) return false;
  if (isVisitor(u)) return false;
  const cur = currentStep(a);
  if (!cur) return false;
  if (cur.byId) return cur.byId === u.id || (isTop(u) && cur.role === 'office' && u.id === 'U3');
  if (u.level > cur.level) return false;
  if (u.level === 1) return true;
  return inScope(u, a.centerId, a.deptId);
}
route('POST', '/api/approvals', async (req, res, ctx) => {
  const u = ctx.user;
  if (isVisitor(u)) return fail(res, 403, '访客不能提交申请');
  const b = ctx.body || {};
  const type = FORM_TYPES[b.type] ? b.type : null;
  if (!type) return fail(res, 400, '请选择表单类型');
  const fields = b.fields || {};
  for (const f of FORM_TYPES[type].fields) if (!String(fields[f] == null ? '' : fields[f]).trim()) return fail(res, 400, `请填写「${f}」`);
  if (type === 'other' && !Object.keys(fields).length) return fail(res, 400, '请至少填写一项申请内容');
  if (type === 'dept_change' && !db().depts.some((d) => d.id === b.targetDeptId)) return fail(res, 400, '请选择目标中心与部门');
  const amount = Number(b.amount) || 0;
  const a = {
    id: store.nextId('approvals', 'A'), type, title: b.title || `${FORM_TYPES[type].name}（${u.name}）`,
    applicantId: u.id, deptId: u.deptId || null, centerId: userCenter(u),
    targetDeptId: type === 'dept_change' ? b.targetDeptId : null,
    fields, amount, steps: stepsFor(u, type, amount),
    status: 'pending', createdAt: now(),
    trail: [{ byId: u.id, at: now(), action: 'submit', note: '提交申请' }],
  };
  if (!a.steps.length) a.steps = [{ byId: 'U3', role: 'office', status: 'pending' }];
  db().approvals.unshift(a);
  addLog({ ...u, ip: ipOf(req) }, 'create', 'approval', a, [{ field: 'type', label: '表单类型', old: '', new: FORM_TYPES[type].name }], '提交审批');
  const first = currentStep(a);
  if (first) pushNotice([first.byId], '有待审批事项', `${u.name} 提交了${FORM_TYPES[type].name}`, 'approval', a.id);
  notifyCC(a, '审批抄送：新申请', `${u.name} 提交了${FORM_TYPES[type].name}，当前节点：${userName(first ? first.byId : '')}。`);
  ok(res, a);
});
function approverIds(level, a) {
  return db().users
    .filter((x) => x.status === 'active' && x.id !== a.applicantId)
    .filter((x) => (level === 1 ? x.level === 1 : x.level <= level && inScope(x, a.centerId, a.deptId)))
    .map((x) => x.id);
}
function afterFinalApproval(a, u) {
  const p = a.projectId ? db().projects.find((x) => x.id === a.projectId) : null;
  if (a.type === 'signup' && p) {
    const sg = (p.signups || []).find((s) => s.id === a.signupId || s.userId === a.applicantId);
    if (sg) sg.status = 'approved';
    const exists = db().tasks.some((t) => t.projectId === p.id && (t.assignees || []).includes(a.applicantId) && String(t.remark || '').includes('报名通过'));
    if (!exists) {
      const au = db().users.find((x) => x.id === a.applicantId);
      const t = {
        id: store.nextId('tasks', 'T'), projectId: p.id, deptId: au.deptId || p.deptId, centerId: userCenter(au) || p.centerId,
        title: `${p.name}｜${(a.fields || {})['报名角色'] || '参与'}`, desc: '事件报名通过，自动进入工作进度表。',
        location: '', start: p.start, due: p.due, progress: 0, status: 'todo', taskLevel: 'normal', stars: 2,
        remark: '报名通过自动生成，可在事件下继续增加小任务节点', assignees: [a.applicantId], assigneeId: a.applicantId,
        milestone: false, locked: false, archived: false, createdBy: u.id, updatedBy: u.id, createdAt: now(), updatedAt: now(), aiSource: false,
      };
      db().tasks.push(t);
      pushNotice([a.applicantId], '报名已通过，任务已生成', `${p.name}｜${(a.fields || {})['报名角色'] || '参与'}`, 'task', t.id);
    }
  }
  if (a.type === 'signup_withdraw' && p) {
    const sg = (p.signups || []).find((s) => s.id === a.signupId || s.userId === a.applicantId);
    if (sg) sg.status = 'withdrawn';
    for (const t of db().tasks) if (t.projectId === p.id && String(t.remark || '').includes('报名通过') && (t.assignees || []).includes(a.applicantId)) t.archived = true;
  }
  if (a.type === 'dept_change') {
    const au = db().users.find((x) => x.id === a.applicantId);
    const d = db().depts.find((x) => x.id === a.targetDeptId) || db().depts.find((x) => x.name === (a.fields || {})['目标部门']);
    if (au && d) { au.deptId = d.id; au.centerId = d.centerId; }
  }
  if (FORM_TYPES[a.type] && FORM_TYPES[a.type].finance) {
    const n = {
      id: store.nextId('notices', 'N'), title: `财务公开｜${a.title}`,
      body: `申请已由主席、办公室主任及各中心主任联签通过。\n金额：¥${Number(a.amount || 0).toLocaleString()}\n用途：${Object.values(a.fields || {})[0] || a.title}\n申请人：${userName(a.applicantId)}｜部门：${deptName(a.deptId)}\n凭证与明细见资料库对应目录。`,
      scope: 'all', centerId: null, deptId: null, fromId: u.id, at: now(), pinned: false, requireAck: false, reads: [], section: 'finance', public: true,
    };
    db().notices.push(n);
    pushNotice(db().users.filter((x) => x.status === 'active' && !isVisitor(x)).map((x) => x.id), '财务公开已更新', n.title, 'finance', n.id);
  }
}
route('POST', '/api/approvals/:id/decide', async (req, res, ctx) => {
  const u = ctx.user;
  const a = db().approvals.find((x) => x.id === ctx.params.id);
  if (!a) return fail(res, 404, '审批单不存在');
  if (a.status !== 'pending') return fail(res, 400, '该审批单已结束');
  if (!currentStepApprover(u, a)) { denyLog(req, u, '审批', `越权审批 ${a.id}`); return fail(res, 403, '只有当前节点的审批人可以操作'); }
  const { action, note } = ctx.body || {};
  if (!['approve', 'reject'].includes(action)) return fail(res, 400, '操作不合法');
  if (action === 'reject' && !String(note || '').trim()) return fail(res, 400, '驳回必须填写原因');
  const cur = currentStep(a);
  a.steps[cur.index].status = action === 'approve' ? 'approved' : 'rejected';
  a.steps[cur.index].byId = u.id; a.steps[cur.index].at = now();
  a.trail.push({ byId: u.id, at: now(), action, note: String(note || '') });
  if (action === 'reject') a.status = 'rejected';
  else if (a.steps.every((s) => s.status === 'approved')) { a.status = 'approved'; afterFinalApproval(a, u); }
  addLog({ ...u, ip: ipOf(req) }, action === 'approve' ? 'approve' : 'reject', 'approval', a, [], String(note || ''));
  pushNotice([a.applicantId], action === 'approve' ? '你的申请已通过' : '你的申请被驳回', `${a.title}｜${note || ''}`, 'approval', a.id);
  notifyCC(a, action === 'approve' ? '审批抄送：已通过' : '审批抄送：已驳回', `${a.title} 由 ${u.name} ${action === 'approve' ? '通过' : '驳回'}。${note || ''}`);
  const next = currentStep(a);
  if (next) pushNotice([next.byId], '轮到你审批', `${a.title} 已流转至你`, 'approval', a.id);
  store.save();
  ok(res, a);
});
route('POST', '/api/approvals/:id/resubmit', async (req, res, ctx) => {
  const u = ctx.user;
  const a = db().approvals.find((x) => x.id === ctx.params.id);
  if (!a) return fail(res, 404, '审批单不存在');
  if (a.applicantId !== u.id) return fail(res, 403, '只有申请人可以重新提交');
  if (a.status !== 'rejected') return fail(res, 400, '只有被驳回的申请可以重新提交');
  a.steps = a.steps.map((s) => ({ level: s.level, status: 'pending' }));
  a.status = 'pending';
  a.trail.push({ byId: u.id, at: now(), action: 'resubmit', note: String((ctx.body || {}).note || '') });
  addLog({ ...u, ip: ipOf(req) }, 'resubmit', 'approval', a, [], '重新提交');
  store.save();
  ok(res, a);
});
route('POST', '/api/approvals/:id/urge', async (req, res, ctx) => {
  const u = ctx.user;
  const a = db().approvals.find((x) => x.id === ctx.params.id);
  if (!a) return fail(res, 404, '审批单不存在');
  const cur = currentStep(a);
  if (!cur) return fail(res, 400, '该审批已结束');
  pushNotice(cur.byId ? [cur.byId] : approverIds(cur.level, a), '审批催办', `${u.name} 催办了「${a.title}」`, 'approval', a.id);
  addLog({ ...u, ip: ipOf(req) }, 'urge', 'approval', a, [], '催办');
  ok(res, { urged: true });
});

/* ---- 文件 ---- */
route('POST', '/api/files', async (req, res, ctx) => {
  const u = ctx.user;
  if (!canDo(u, 'uploadFile')) return fail(res, 403, '你没有上传文件的权限');
  const b = ctx.body || {};
  const name = String(b.name || '').trim().slice(0, 120);
  const content = String(b.content || '');
  if (!name || !content) return fail(res, 400, '缺少文件名或内容');
  const buf = Buffer.from(content, 'base64');
  if (buf.length > 30 * 1024 * 1024) return fail(res, 400, '单个文件不能超过 30MB');
  const contentType = /^[\w.+-]+\/[\w.+-]+$/.test(String(b.type || '')) ? String(b.type).slice(0, 100) : 'application/octet-stream';
  const deptId = String(b.deptId || u.deptId || 'D0');
  if (!db().depts.some((d) => d.id === deptId)) return fail(res, 400, '请选择部门');
  if (u.level !== 1 && !inScope(u, null, deptId)) return fail(res, 403, '只能上传到本部门或本中心目录');
  const id = store.nextId('files', 'F');
  const ext = (name.split('.').pop() || '').toLowerCase();
  const storageFile = { id, ext, name };
  if (!r2.enabled() && REQUIRE_R2) {
    return fail(res, 503, '生产环境未配置 Cloudflare R2，已拒绝把文件写入临时磁盘；请补齐 R2_* 环境变量');
  }
  if (r2.enabled()) {
    try {
      await r2.putFile(storageFile, buf, contentType);
    } catch (e) {
      console.error('[r2] 上传失败', e.message);
      return fail(res, 502, '文件上传到 R2 失败，请稍后重试');
    }
  } else {
    fs.writeFileSync(path.join(FILE_DIR, `${id}.${ext || 'bin'}`), buf);
  }
  const f = {
    id, name, deptId, centerId: centerOfDept(deptId), projectId: b.projectId || null,
    folder: String(b.folder || '未分类'), visibility: ['all', 'dept', 'level1', 'project'].includes(b.visibility) ? b.visibility : 'dept',
    viewLevel: ['all', 'dept', 'center', 'level1'].includes(b.viewLevel) ? b.viewLevel : 'all',
    downloadLevel: ['all', 'dept', 'center', 'level1'].includes(b.downloadLevel) ? b.downloadLevel : 'all',
    archived: false, size: buf.length, ext, uploaderId: u.id, at: now(), downloadCount: 0,
    mime: contentType,
    storage: r2.enabled() ? 'r2' : 'local',
    r2Key: r2.enabled() ? r2.objectKey(storageFile) : null,
    r2Url: r2.enabled() ? r2.publicUrl(storageFile) : null,
  };
  db().files.unshift(f);
  addLog({ ...u, ip: ipOf(req) }, 'upload', 'file', f, [{ field: 'name', label: '文件名', old: '', new: name }], '上传文件');
  ok(res, f);
});
route('PATCH', '/api/files/:id', async (req, res, ctx) => {
  const u = ctx.user;
  const f = db().files.find((x) => x.id === ctx.params.id);
  if (!f) return fail(res, 404, '文件不存在');
  if (!canDo(u, 'manageFiles') && f.uploaderId !== u.id) return fail(res, 403, '你没有调整文件权限的权限');
  const b = ctx.body || {};
  const changes = [];
  if (['all', 'dept', 'center', 'level1'].includes(b.viewLevel)) { changes.push({ field: 'viewLevel', label: '查看权限', old: f.viewLevel, new: b.viewLevel }); f.viewLevel = b.viewLevel; }
  if (['all', 'dept', 'center', 'level1'].includes(b.downloadLevel)) { changes.push({ field: 'downloadLevel', label: '下载权限', old: f.downloadLevel, new: b.downloadLevel }); f.downloadLevel = b.downloadLevel; }
  if (b.folder) { changes.push({ field: 'folder', label: '文件夹', old: f.folder, new: String(b.folder) }); f.folder = String(b.folder); }
  if (b.name) { changes.push({ field: 'name', label: '文件名', old: f.name, new: String(b.name) }); f.name = String(b.name); }
  if (b.archived != null) { changes.push({ field: 'archived', label: '归档', old: !!f.archived, new: !!b.archived }); f.archived = !!b.archived; }
  if (!changes.length) return ok(res, { ...f, unchanged: true });
  addLog({ ...u, ip: ipOf(req) }, 'update', 'file', f, changes, '调整文件权限 / 整理归档');
  ok(res, f);
});
route('DELETE', '/api/files/:id', async (req, res, ctx) => {
  const u = ctx.user;
  if (u.level !== 1) return fail(res, 403, '只有一级权限可以删除文件');
  const i = db().files.findIndex((x) => x.id === ctx.params.id);
  if (i < 0) return fail(res, 404, '文件不存在');
  const f = db().files[i];
  db().files.splice(i, 1);
  if (f.storage === 'r2' || f.r2Key) {
    try { await r2.deleteFile(f); } catch (e) { console.error('[r2] 删除失败', e.message); }
  } else {
    try { fs.unlinkSync(path.join(FILE_DIR, `${f.id}.${f.ext || 'bin'}`)); } catch {}
  }
  addLog({ ...u, ip: ipOf(req) }, 'delete', 'file', f, [{ field: 'name', label: '文件名', old: f.name, new: '' }], '删除文件（二次确认）');
  ok(res, { deleted: true });
});
route('GET', '/api/files/:id/download', async (req, res, ctx) => {
  const u = ctx.user;
  const f = db().files.find((x) => x.id === ctx.params.id);
  if (!f) return fail(res, 404, '文件不存在');
  if (!canDownloadFile(u, f)) { denyLog(req, u, '下载文件', `越权下载 ${f.id}`); return fail(res, 403, '你没有该文件的下载权限'); }
  f.downloadCount = (f.downloadCount || 0) + 1;
  addLog({ ...u, ip: ipOf(req) }, 'download', 'file', f, [], `下载文件 ${f.name}`);
  if (f.storage === 'r2' || f.r2Key) {
    try {
      const obj = await r2.getFile(f);
      const headers = {
        'Content-Type': f.mime || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="file-${f.id}.${f.ext || 'bin'}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        'Cache-Control': 'no-store',
      };
      if (obj.contentLength) headers['Content-Length'] = String(obj.contentLength);
      res.writeHead(200, headers);
      if (obj.stream && typeof obj.stream.pipe === 'function') {
        obj.stream.pipe(res);
      } else {
        const bytes = await obj.stream.transformToByteArray();
        res.end(Buffer.from(bytes));
      }
      return;
    } catch (e) {
      console.error('[r2] 读取文件失败', e.message);
      return fail(res, 502, '文件读取失败，请稍后重试');
    }
  }
  const p = path.join(FILE_DIR, `${f.id}.${f.ext || 'bin'}`);
  if (!fs.existsSync(p)) return fail(res, 404, '文件实体已丢失');
  const buf = fs.readFileSync(p);
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': buf.length,
    'Content-Disposition': `attachment; filename="file-${f.id}.${f.ext || 'bin'}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
  });
  res.end(buf);
});

/* ---- AI 解析（本地规则引擎，可替换为 Kimi/通义等模型） ---- */
const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
function addDaysStr(s, n) { const d = new Date(s + 'T00:00:00+08:00'); d.setDate(d.getDate() + n); return iso(d); }
function parseWhen(text, base) {
  const out = {};
  const m = text.match(/(\d{1,2})月(\d{1,2})[日号]?(?:到|至|-|~)?(\d{1,2})?[日号]?/);
  if (m) {
    const y = base.slice(0, 4);
    out.start = `${y}-${pad(CN_NUM[m[1]] || Number(m[1]))}-${pad(Number(m[2]))}`;
    out.due = m[3] ? `${y}-${pad(CN_NUM[m[1]] || Number(m[1]))}-${pad(Number(m[3]))}` : out.start;
    return out;
  }
  const nextWeek = text.match(/下(?:个)?(?:周|星期)([一二三四五六日天])?/);
  if (nextWeek) {
    const d = new Date(base + 'T00:00:00+08:00');
    const idx = '一二三四五六日'.indexOf((nextWeek[1] || '一').replace('天', '日'));
    const cur = d.getDay() === 0 ? 7 : d.getDay();
    const delta = 7 - cur + 1 + (idx < 0 ? 0 : idx);
    out.start = addDaysStr(base, delta);
    out.due = out.start;
  }
  return out;
}
function aiParse(text, base) {
  const raw = String(text || '').trim();
  const draft = { raw, warnings: [] };
  const when = parseWhen(raw, base);
  if (when.start) { draft.start = when.start; draft.due = when.due; } else draft.warnings.push('未识别到日期，请补全开始与结束日期');
  const lv = raw.match(/一级响应|二级响应|三级响应/);
  draft.taskLevel = lv ? ({ 一级响应: 'L1', 二级响应: 'L2', 三级响应: 'L3' })[lv[0]] : 'normal';
  const pj = db().projects.find((p) => raw.includes(p.name.split('·')[0])) || db().projects.find((p) => raw.includes(p.name));
  if (pj) { draft.projectId = pj.id; draft.deptId = pj.deptId; } else draft.warnings.push('未匹配到项目，保存时请选择所属项目');
  const names = db().users.filter((u) => raw.includes(u.name)).map((u) => u.id);
  if (names.length) { draft.assignees = names; draft.deptId = draft.deptId || (db().users.find((u) => u.id === names[0]) || {}).deptId; } else draft.warnings.push('未识别到责任人，请点选');
  const loc = raw.match(/在?([\u4e00-\u9fa5]{2,8}市[\u4e00-\u9fa5]{0,10}?[区县])/);
  if (loc) draft.location = `中国${loc[1]}`;
  const stars = raw.match(/(\d)星/);
  draft.stars = stars ? Number(stars[1]) : (draft.taskLevel === 'L1' ? 5 : draft.taskLevel === 'L2' ? 4 : 3);
  let title = raw
    .replace(/(下(?:个)?(?:周|星期)[一二三四五六日天]?前?|\d{1,2}月\d{1,2}[日号]?(?:到|至|-|~)?\d{0,2}[日号]?前?)/g, '')
    .replace(/(一级|二级|三级)响应|普通/g, '')
    .replace(/\d星/g, '')
    .replace(/负责人[:：]?/g, '')
    .replace(/,|，|。|；|;/g, ' ')
    .trim();
  for (const u of db().users) title = title.replace(u.name, '');
  draft.title = title.replace(/\s+/g, ' ').trim().slice(0, 60) || '未命名任务';
  if (draft.taskLevel === 'L1' && draft.stars < 4) draft.warnings.push('一级响应建议标记 4~5 星');
  return draft;
}
route('POST', '/api/ai/parse', async (req, res, ctx) => {
  const u = ctx.user;
  const text = String((ctx.body || {}).text || '');
  if (text.trim().length < 4) return fail(res, 400, '至少输入一句话，例如“下周三前完成中期汇报初剪，负责人朱泽霖，三级响应”');
  const draft = aiParse(text, today());
  const id = store.nextId('aiPending', 'AI');
  const row = { id, fromId: u.id, at: now(), raw: text, draft, status: 'pending' };
  db().aiPending.unshift(row);
  addLog({ ...u, ip: ipOf(req) }, 'ai', 'task', { id, name: 'AI 解析' }, [], '自然语言解析任务');
  ok(res, row);
});
route('POST', '/api/ai/:id/confirm', async (req, res, ctx) => {
  const u = ctx.user;
  const row = db().aiPending.find((x) => x.id === ctx.params.id);
  if (!row) return fail(res, 404, '待确认记录不存在');
  if (row.status !== 'pending') return fail(res, 400, '该记录已处理');
  if (u.level === 1 || row.fromId === u.id) {
    const b = (ctx.body || {}).task || row.draft;
    const { task, errs } = buildTask(u, { ...b, aiSource: true, reason: 'AI 解析生成（已人工确认）' });
    if (errs) return fail(res, 400, `请补全：${errs.join('、')}`, { fields: errs });
    db().tasks.push(task);
    row.status = 'confirmed'; row.taskId = task.id;
    addLog({ ...u, ip: ipOf(req) }, 'create', 'task', task, [{ field: 'title', label: LABEL.title, old: '', new: task.title }], 'AI 解析生成，人工确认');
    taskSideEffects(u, task, true);
    return ok(res, task);
  }
  row.status = 'dismissed';
  ok(res, { dismissed: true });
});

/* ---- 用户 / 组织 / 后台 ---- */
route('POST', '/api/admin/regreqs/:id', async (req, res, ctx) => {
  const u = ctx.user;
  if (!canDo(u, 'manageOrg')) { denyLog(req, u, '注册审批', '非办公室/主席'); return fail(res, 403, '只有办公室主任与主席可以审批注册'); }
  const r = db().regReqs.find((x) => x.id === ctx.params.id);
  if (!r) return fail(res, 404, '申请不存在');
  if (r.status !== 'pending') return fail(res, 400, '该申请已处理');
  const b = ctx.body || {};
  if (b.action === 'reject') {
    if (!String(b.note || '').trim()) return fail(res, 400, '驳回需填写原因');
    r.status = 'rejected'; r.note = b.note;
    addLog({ ...u, ip: ipOf(req) }, 'reject', 'user', { id: r.id, name: r.name }, [], `驳回注册：${b.note}`);
    return ok(res, r);
  }
  const deptId = b.deptId || r.deptId;
  const level = [1, 2, 3].includes(Number(b.level)) ? Number(b.level) : 3;
  let username = String(b.username || '').trim().toLowerCase();
  if (!/^[a-z0-9_.-]{3,20}$/.test(username)) username = `member${db().users.length + 1}`;
  while (db().users.some((x) => x.username === username)) username = `${username}1`.slice(0, 20);
  const nu = {
    id: store.nextId('users', 'U'), username, name: r.name, title: b.title || '部员', level, deptId,
    centerId: centerOfDept(deptId), status: 'active', mustChangePassword: true,
    password: store.hashPassword(store.INIT_PW), phone: r.phone, email: r.email, avatar: '#004098',
    createdAt: now(), lastLoginAt: null, logsReadAt: null,
  };
  db().users.push(nu);
  r.status = 'approved'; r.userId = nu.id;
  addLog({ ...u, ip: ipOf(req) }, 'approve', 'user', nu, [{ field: 'level', label: '权限级别', old: '', new: LEVEL_RANK[level] }], `通过注册并分配 ${deptName(deptId)}`);
  ok(res, { user: publicUser(nu), account: nu.username, initPassword: store.INIT_PW });
});
route('PATCH', '/api/users/:id', async (req, res, ctx) => {
  const u = ctx.user;
  if (!canDo(u, 'manageOrg')) { denyLog(req, u, '修改账号', '非办公室/主席'); return fail(res, 403, '只有办公室主任与主席可以调整账号'); }
  const t = db().users.find((x) => x.id === ctx.params.id);
  if (!t) return fail(res, 404, '账号不存在');
  const b = ctx.body || {};
  const changes = [];
  if (b.level != null && [1, 2, 3].includes(Number(b.level))) {
    if (t.id === u.id && Number(b.level) !== 1) return fail(res, 400, '不能撤销自己的管理员权限');
    changes.push({ field: 'level', label: '权限级别', old: t.level, new: Number(b.level) }); t.level = Number(b.level);
  }
  if (b.deptId != null) {
    if (b.deptId && !db().depts.some((d) => d.id === b.deptId)) return fail(res, 400, '部门不存在');
    changes.push({ field: 'deptId', label: '所属部门', old: t.deptId || '中心层级', new: b.deptId ? deptName(b.deptId) : '中心层级（不指定部门）' });
    t.deptId = b.deptId || null;
    if (b.deptId) t.centerId = centerOfDept(b.deptId);
  }
  if (b.centerId !== undefined) {
    if (b.centerId && !db().centers.some((c) => c.id === b.centerId)) return fail(res, 400, '中心不存在');
    t.centerId = b.centerId || null;
  }
  if (b.title != null) { changes.push({ field: 'title', label: '职务', old: t.title, new: b.title }); t.title = String(b.title); }
  if (b.status && ['active', 'disabled'].includes(b.status)) {
    if (t.id === u.id) return fail(res, 400, '不能停用自己的账号');
    changes.push({ field: 'status', label: '账号状态', old: t.status, new: b.status }); t.status = b.status;
  }
  if (b.resetPassword) { t.password = store.hashPassword(store.INIT_PW); t.mustChangePassword = true; changes.push({ field: 'password', label: '重置密码', old: '原密码', new: store.INIT_PW }); }
  if (!changes.length) return ok(res, { unchanged: true });
  addLog({ ...u, ip: ipOf(req) }, 'update', 'user', t, changes, b.note || '调整账号');
  store.save();
  ok(res, publicUser(t));
});
route('POST', '/api/org/:kind', async (req, res, ctx) => {
  const u = ctx.user;
  if (!canDo(u, 'manageOrg')) return fail(res, 403, '只有办公室主任与主席可以调整组织架构');
  const kind = ctx.params.kind;
  const b = ctx.body || {};
  const name = String(b.name || '').trim();
  if (!name) return fail(res, 400, '名称不能为空');
  if (kind === 'dept') {
    const row = { id: store.nextId('depts', 'D'), name, centerId: b.centerId || null, duty: String(b.duty || '') };
    db().depts.push(row);
    addLog({ ...u, ip: ipOf(req) }, 'create', 'dept', row, [], '新增部门');
    return ok(res, row);
  }
  if (kind === 'group') {
    const row = { id: store.nextId('groups', 'G'), name, centerId: b.centerId || null, note: String(b.note || '') };
    db().groups.push(row);
    addLog({ ...u, ip: ipOf(req) }, 'create', 'group', row, [], '新增项目组');
    return ok(res, row);
  }
  fail(res, 400, '不支持的组织类型');
});
route('POST', '/api/admin/settings', async (req, res, ctx) => {
  const u = ctx.user;
  if (!isTop(u)) return fail(res, 403, '只有主席与办公室主任可以修改系统参数');
  const b = ctx.body || {};
  const d = db();
  const changes = [];
  const set = (k, v, label) => { if (d.settings[k] === v) return; changes.push({ field: k, label, old: d.settings[k], new: v }); d.settings[k] = v; };
  if (b.advanceDays != null) set('advanceDays', Math.max(0, Math.min(14, Number(b.advanceDays) || 1)), '到期提醒提前天数');
  if (b.allowUserUpload != null) set('allowUserUpload', !!b.allowUserUpload, '三级成员上传权限');
  if (b.noticePublic != null) set('noticePublic', !!b.noticePublic, '公告对访客公开');
  if (b.orgName) set('orgName', String(b.orgName).slice(0, 30), '社名');
  if (b.permGrants) {
    if (!isChair(u)) return fail(res, 403, '权限配置仅主席可修改');
    const allowKeys = ['publishNotice', 'approveFinance', 'manageOrg', 'manageFiles', 'viewLogs', 'managePermissions', 'createProject', 'createForm', 'exportTasks', 'uploadFile'];
    const next = {};
    for (const k of allowKeys) if (Array.isArray(b.permGrants[k])) next[k] = b.permGrants[k].filter((id) => db().users.some((x) => x.id === id));
    changes.push({ field: 'permGrants', label: '职能权限配置', old: '原配置', new: '主席调整' });
    d.settings.permGrants = next;
  }
  if (!changes.length) return ok(res, { unchanged: true });
  addLog({ ...u, ip: ipOf(req) }, 'update', 'system', { id: '', name: '系统参数' }, changes, '管理员修改系统参数');
  store.save();
  ok(res, d.settings);
});

route('POST', '/api/notifications/:id/read', async (req, res, ctx) => {
  const m = db().notifications.find((x) => x.id === ctx.params.id && x.toId === ctx.user.id);
  if (!m) return fail(res, 404, '消息不存在');
  m.read = true; m.readAt = now();
  store.save();
  ok(res, { read: true });
});

route('GET', '/api/admin/backup', async (req, res, ctx) => {
  if (!isTop(ctx.user)) return fail(res, 403, '只有主席与办公室主任可以备份数据');
  addLog({ ...ctx.user, ip: ipOf(req) }, 'backup', 'system', { id: '', name: '数据备份' }, [], '下载 db.json 备份');
  const buf = fs.readFileSync(store.DB_FILE);
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="oa-backup-${today()}.json"` });
  res.end(buf);
});

/* ---- 日志 / 导出 ---- */
route('GET', '/api/logs', async (req, res, ctx) => {
  const u = ctx.user;
  if (!canDo(u, 'viewLogs')) return fail(res, 403, '修改日志仅办公室主任与主席可查看');
  let rows = db().logs;
  const q = ctx.query;
  if (q.userId) rows = rows.filter((l) => l.userId === q.userId);
  if (q.action) rows = rows.filter((l) => l.action === q.action);
  if (q.module) rows = rows.filter((l) => l.targetType === q.module);
  if (q.from) rows = rows.filter((l) => l.at.slice(0, 10) >= q.from);
  if (q.to) rows = rows.filter((l) => l.at.slice(0, 10) <= q.to);
  if (q.keyword) {
    const k = String(q.keyword).toLowerCase();
    rows = rows.filter((l) => [l.userName, l.targetName, l.reason, l.action].join(' ').toLowerCase().includes(k));
  }
  ok(res, { total: rows.length, rows: rows.slice(0, 500) });
});
route('POST', '/api/logs/read', async (req, res, ctx) => {
  if (!canDo(ctx.user, 'viewLogs')) return fail(res, 403, '仅办公室主任与主席');
  ctx.user.logsReadAt = now();
  store.save();
  ok(res, { read: true });
});

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function csvLine(arr) { return arr.map(csvCell).join(',') + '\r\n'; }
route('GET', '/api/export/tasks.csv', async (req, res, ctx) => {
  const u = ctx.user;
  if (!canDo(u, 'exportTasks')) return fail(res, 403, '你没有导出工作数据的权限（一级全部，二级本中心/部门）');
  const q = ctx.query;
  let rows = db().tasks.filter((t) => canSeeTask(u, t));
  if (u.level === 2 && !isTop(u)) rows = rows.filter((t) => inScope(u, t.centerId, t.deptId));
  if (q.deptId) rows = rows.filter((t) => t.deptId === q.deptId);
  if (q.centerId) rows = rows.filter((t) => t.centerId === q.centerId);
  if (q.level) rows = rows.filter((t) => t.taskLevel === q.level);
  if (q.status) rows = rows.filter((t) => t.status === q.status);
  if (q.assignee) rows = rows.filter((t) => (t.assignees || []).includes(q.assignee));
  if (q.from) rows = rows.filter((t) => t.due >= q.from);
  if (q.to) rows = rows.filter((t) => t.start <= q.to);

  // 考核口径：责任人在全部任务（去重后的任务集合）中出现的次数
  const appear = {};
  for (const t of db().tasks) for (const id of t.assignees || []) appear[id] = (appear[id] || 0) + 1;
  const assessment = db().users
    .filter((x) => appear[x.id])
    .map((x) => {
      const mine = db().tasks.filter((t) => (t.assignees || []).includes(x.id));
      return {
        id: x.id, name: x.name, dept: deptName(x.deptId), center: centerName(userCenter(x)),
        count: appear[x.id], done: mine.filter((t) => t.status === 'done').length,
        doing: mine.filter((t) => t.status === 'doing').length, l1: mine.filter((t) => t.taskLevel === 'L1').length,
        overdue: mine.filter((t) => t.status !== 'done' && t.due < today()).length,
      };
    })
    .sort((a, b) => b.count - a.count);

  const meta = `# 导出人：${u.name}（${scopeLabel(u)}）｜导出时间：${now()}｜筛选条件：${q.deptId ? deptName(q.deptId) : '全部部门'} / ${q.level ? TLEVEL[q.level] : '全部等级'} / ${q.status ? STATUS[q.status] : '全部状态'} / ${q.from || '不限起'} ~ ${q.to || '不限止'}`;
  let out = meta + '\r\n';
  out += csvLine(['工作位置', '工作计划明细', '责任人', '责任人考核（累计参与任务次数）', '所属部门', '所属中心', '所属项目', '开始日期', '计划结束日期', '完成进度(%)', '完成状态', '任务等级', '重要登记', '备注', '更新时间']);
  for (const t of rows) {
    const p = db().projects.find((x) => x.id === t.projectId);
    const assess = (t.assignees || []).map((id) => `${userName(id)}(${appear[id] || 0}次)`).join('、');
    out += csvLine([t.location, t.title, (t.assignees || []).map(userName).join('、'), assess, deptName(t.deptId), centerName(t.centerId), p ? p.name : '', t.start, t.due, t.progress, STATUS[t.status], TLEVEL[t.taskLevel], `${t.stars}星`, t.remark, t.updatedAt.slice(0, 16).replace('T', ' ')]);
  }
  out += '\r\n';
  out += csvLine(['考核统计（数据来源：责任人在所有任务中的重复出现次数）']);
  out += csvLine(['排名', '姓名', '部门', '中心', '参与任务次数', '已完成', '进行中', '一级响应', '逾期']);
  assessment.forEach((a, i) => out += csvLine([i + 1, a.name, a.dept, a.center, a.count, a.done, a.doing, a.l1, a.overdue]));
  addLog({ ...u, ip: ipOf(req) }, 'export', 'task', { id: '', name: '工作进度统计' }, [{ field: 'count', label: '导出条数', old: 0, new: rows.length }], '导出 Excel(CSV)，含考核统计');
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="tasks-${today()}.csv"; filename*=UTF-8''${encodeURIComponent(`工作进度表-${today()}.csv`)}` });
  res.end('\ufeff' + out);
});
route('GET', '/api/export/logs.csv', async (req, res, ctx) => {
  if (!canDo(ctx.user, 'viewLogs')) return fail(res, 403, '只有主席与办公室主任可以导出日志');
  let out = `# 导出人：${ctx.user.name}｜${now()}\r\n`;
  out += csvLine(['时间', '操作人', '动作', '模块', '对象', '变更内容', '原因', 'IP']);
  for (const l of db().logs) out += csvLine([l.at.slice(0, 19).replace('T', ' '), l.userName, l.action, l.targetType, l.targetName, (l.changes || []).map((c) => `${c.label}:${c.old}→${c.new}`).join('; '), l.reason, l.ip]);
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="logs-${today()}.csv"` });
  res.end('\ufeff' + out);
});
route('GET', '/api/export/approvals.csv', async (req, res, ctx) => {
  const u = ctx.user;
  const rows = db().approvals.filter((a) => u.level === 1 || a.applicantId === u.id || currentStepApprover(u, a));
  let out = `# 导出人：${u.name}｜${now()}\r\n`;
  out += csvLine(['编号', '类型', '标题', '申请人', '部门', '金额', '状态', '提交时间']);
  for (const a of rows) out += csvLine([a.id, FORM_TYPES[a.type].name, a.title, userName(a.applicantId), deptName(a.deptId), a.amount, a.status, a.createdAt.slice(0, 16).replace('T', ' ')]);
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="approvals-${today()}.csv"` });
  res.end('\ufeff' + out);
});

/* ---- 事务对接 / 会议纪要 ---- */
function contactInScope(u, c) {
  return !!u; // 会议与对接对全社可见，编辑仍由负责人/上级控制
}
route('GET', '/api/contacts', async (req, res, ctx) => {
  const u = ctx.user;
  ok(res, {
    contacts: db().contacts.filter((c) => contactInScope(u, c)),
    meetings: db().meetings.filter((m) => contactInScope(u, m)),
  });
});
route('POST', '/api/contacts', async (req, res, ctx) => {
  const u = ctx.user, b = ctx.body || {};
  const item = String(b.item || '').trim();
  if (!item) return fail(res, 400, '对接事项不能为空');
  const deptId = db().depts.some((d) => d.id === b.deptId) ? b.deptId : (u.deptId || null);
  const c = {
    id: store.nextId('contacts', 'C'), type: 'contact',
    org: String(b.org || '').trim(), person: String(b.person || '').trim(),
    item, progress: String(b.progress || '').trim(), status: b.status === 'done' ? 'done' : 'doing',
    nextFollow: String(b.nextFollow || ''), projectId: b.projectId || null,
    ownerId: db().users.some((x) => x.id === b.ownerId) ? b.ownerId : u.id,
    deptId, centerId: centerOfDept(deptId) || u.centerId || null,
    note: String(b.note || ''), createdBy: u.id, at: now(), updatedAt: now(),
  };
  db().contacts.push(c);
  addLog({ ...u, ip: ipOf(req) }, 'create', 'contact', c, [{ field: 'item', label: '对接事项', old: '', new: item }], '登记对外对接');
  store.save();
  ok(res, c);
});
route('PATCH', '/api/contacts/:id', async (req, res, ctx) => {
  const u = ctx.user, b = ctx.body || {};
  const c = db().contacts.find((x) => x.id === ctx.params.id);
  if (!c) return fail(res, 404, '对接记录不存在');
  if (!contactInScope(u, c)) { denyLog(req, u, '编辑对接', c.id); return fail(res, 403, '你无权修改该对接记录'); }
  const draft = { ...c };
  const changes = [];
  const set = (f, v, label) => { if (String(draft[f] || '') === String(v || '')) return; changes.push({ field: f, label, old: draft[f], new: v }); draft[f] = v; };
  if (b.org != null) set('org', String(b.org).trim(), '对接单位');
  if (b.person != null) set('person', String(b.person).trim(), '对接人');
  if (b.item != null) { const v = String(b.item).trim(); if (!v) return fail(res, 400, '对接事项不能为空'); set('item', v, '对接事项'); }
  if (b.progress != null) set('progress', String(b.progress).trim(), '进展');
  if (b.nextFollow != null) set('nextFollow', String(b.nextFollow), '下次跟进');
  if (b.note != null) set('note', String(b.note), '备注');
  if (b.status != null) set('status', b.status === 'done' ? 'done' : 'doing', '状态');
  if (b.ownerId != null && db().users.some((x) => x.id === b.ownerId)) set('ownerId', b.ownerId, '负责人');
  if (b.projectId !== undefined) set('projectId', b.projectId || null, '关联项目');
  if (!changes.length) return ok(res, { ...c, unchanged: true });
  draft.updatedAt = now();
  Object.assign(c, draft);
  addLog({ ...u, ip: ipOf(req) }, 'update', 'contact', c, changes, b.reason || '更新对接进展');
  store.save();
  ok(res, c);
});
route('POST', '/api/meetings/parse', async (req, res, ctx) => {
  const u = ctx.user;
  if (isVisitor(u)) return fail(res, 403, '访客不能使用 AI 识别');
  const text = String((ctx.body || {}).text || '').trim();
  if (text.length < 6) return fail(res, 400, '请先填写会议结论');
  const projectId = (ctx.body || {}).projectId || null;
  const lines = text.split(/\n|；|;/).map((s) => s.replace(/^\s*\d+[\.、)]\s*/, '').trim()).filter((s) => s.length >= 5);
  const items = lines.slice(0, 8).map((line) => {
    const draft = aiParse(line, today());
    if (projectId) draft.projectId = projectId;
    draft.title = draft.title.replace(/^(由|请|安排|要求)/, '').slice(0, 50);
    draft.desc = line;
    return draft;
  });
  addLog({ ...u, ip: ipOf(req) }, 'ai', 'meeting', { id: '', name: '会议纪要识别' }, [], `识别 ${items.length} 条行动项`);
  ok(res, { items });
});
route('POST', '/api/meetings', async (req, res, ctx) => {
  const u = ctx.user, b = ctx.body || {};
  if (isVisitor(u)) return fail(res, 403, '访客不能记录会议');
  const title = String(b.title || '').trim();
  if (!title) return fail(res, 400, '会议主题不能为空');
  const deptId = db().depts.some((d) => d.id === b.deptId) ? b.deptId : (u.deptId || null);
  const m = {
    id: store.nextId('meetings', 'MT'), type: 'meeting',
    title, date: String(b.date || today()), place: String(b.place || ''),
    attendees: (Array.isArray(b.attendees) ? b.attendees : []).filter((id) => db().users.some((x) => x.id === id)),
    conclusion: String(b.conclusion || '').trim(), projectId: b.projectId || null,
    ownerId: u.id, deptId, centerId: centerOfDept(deptId) || u.centerId || null,
    at: now(), createdBy: u.id,
  };
  db().meetings.unshift(m);
  addLog({ ...u, ip: ipOf(req) }, 'create', 'meeting', m, [{ field: 'title', label: '会议主题', old: '', new: title }], '记录会议纪要');
  const created = [];
  for (const t of (Array.isArray(b.tasks) ? b.tasks : [])) {
    if (!t.title || !Array.isArray(t.assignees) || !t.assignees.length || !t.start || !t.due) continue;
    const { task, errs } = buildTask(u, { ...t, meetingSource: true, projectId: t.projectId || m.projectId, desc: t.desc || `来源会议：${m.title}`, deptId: t.deptId || m.deptId, reason: '会议纪要识别生成' });
    if (errs) continue;
    db().tasks.push(task);
    created.push(task);
    addLog({ ...u, ip: ipOf(req) }, 'create', 'task', task, [{ field: 'title', label: LABEL.title, old: '', new: task.title }], '会议纪要自动生成任务');
  }
  if (created.length) {
    m.createdTasks = created.map((t) => t.id);
    pushNotice(created.flatMap((t) => t.assignees || []), '会议已生成你的任务', `${m.title}｜${created.length} 条行动项已同步到工作进度表与看板`, 'meeting', m.id);
  }
  store.save();
  ok(res, { ...m, tasks: created });
});

/* ---- 收集表 ---- */
function formInScope(u, f) {
  if (u.level === 1 || f.creatorId === u.id) return true;
  if (f.scope === 'all') return true;
  if (f.scope === 'center') return f.centerId === u.centerId;
  if (f.scope === 'dept') return f.deptId === u.deptId;
  return false;
}
function canManageForm(u, f) {
  if (u.level === 1 || f.creatorId === u.id) return true;
  return u.level === 2 && ((f.centerId && f.centerId === u.centerId) || (f.deptId && f.deptId === u.deptId));
}
function publicForm(u, f, withRows) {
  const rows = f.responses || [];
  const out = { ...f, responses: undefined, responseCount: rows.length, myResponse: (rows.find((r) => r.userId === u.id) || null), canManage: canManageForm(u, f) };
  if (withRows && canManageForm(u, f)) out.rows = rows;
  return out;
}
route('GET', '/api/forms', async (req, res, ctx) => {
  const u = ctx.user;
  if (isVisitor(u)) return ok(res, { forms: [] });
  ok(res, { forms: db().forms.filter((f) => formInScope(u, f)).map((f) => publicForm(u, f, false)) });
});
route('POST', '/api/forms', async (req, res, ctx) => {
  const u = ctx.user, b = ctx.body || {};
  if (!canDo(u, 'createForm')) return fail(res, 403, '只有一、二级权限可以创建收集表');
  const title = String(b.title || '').trim();
  const fields = (Array.isArray(b.fields) ? b.fields : []).filter((f) => f && String(f.label || '').trim()).map((f, i) => ({
    key: 'f' + (i + 1), label: String(f.label).trim(), type: ['text', 'textarea', 'number', 'date', 'select'].includes(f.type) ? f.type : 'text',
    required: !!f.required, options: Array.isArray(f.options) ? f.options : String(f.options || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean),
  }));
  if (!title) return fail(res, 400, '收集表标题不能为空');
  if (!fields.length) return fail(res, 400, '至少需要一个收集字段');
  const scope = ['all', 'center', 'dept'].includes(b.scope) ? b.scope : 'dept';
  const deptId = scope === 'dept' ? (db().depts.some((d) => d.id === b.deptId) ? b.deptId : u.deptId) : null;
  const reqCenter = String(b.centerId || '');
  const centerId = scope === 'center'
    ? (db().centers.some((c) => c.id === reqCenter) && (u.level === 1 || reqCenter === userCenter(u)) ? reqCenter : (u.centerId || centerOfDept((u.deptId || ''))))
    : (deptId ? centerOfDept(deptId) : u.centerId || null);
  if (scope === 'dept' && !inScope(u, null, deptId)) return fail(res, 403, '只能向本部门或本中心部门发放收集表');
  if (scope === 'center' && u.level === 2 && centerId !== userCenter(u)) return fail(res, 403, '只能在本中心范围内发放收集表');
  const f = {
    id: store.nextId('forms', 'FM'), title, desc: String(b.desc || ''), scope, deptId, centerId,
    deadline: String(b.deadline || ''), status: 'open', fields, responses: [],
    creatorId: u.id, at: now(),
  };
  db().forms.unshift(f);
  addLog({ ...u, ip: ipOf(req) }, 'create', 'form', f, [{ field: 'title', label: '收集表', old: '', new: title }], '创建收集表');
  store.save();
  ok(res, publicForm(u, f, false));
});
route('PATCH', '/api/forms/:id', async (req, res, ctx) => {
  const u = ctx.user, b = ctx.body || {};
  const f = db().forms.find((x) => x.id === ctx.params.id);
  if (!f) return fail(res, 404, '收集表不存在');
  if (!canManageForm(u, f)) { denyLog(req, u, '管理收集表', f.id); return fail(res, 403, '你无权管理该收集表'); }
  if (b.status != null && ['open', 'closed'].includes(b.status)) {
    f.status = b.status;
    addLog({ ...u, ip: ipOf(req) }, 'update', 'form', f, [{ field: 'status', label: '状态', old: '', new: b.status === 'open' ? '进行中' : '已截止' }], '调整收集表状态');
    store.save();
  }
  ok(res, publicForm(u, f, false));
});
route('POST', '/api/forms/:id/submit', async (req, res, ctx) => {
  const u = ctx.user, b = ctx.body || {};
  if (isVisitor(u)) return fail(res, 403, '访客不能填写收集表');
  const f = db().forms.find((x) => x.id === ctx.params.id);
  if (!f) return fail(res, 404, '收集表不存在');
  if (!formInScope(u, f)) { denyLog(req, u, '填写收集表', f.id); return fail(res, 403, '你不在该收集表范围内'); }
  if (f.status !== 'open') return fail(res, 400, '该收集表已截止');
  if (f.deadline && today() > f.deadline) return fail(res, 400, '已超过截止日期');
  const ans = b.answers || {};
  const missing = f.fields.filter((x) => x.required && !String(ans[x.key] == null ? '' : ans[x.key]).trim());
  if (missing.length) return fail(res, 400, `请填写：${missing.map((x) => x.label).join('、')}`, { fields: missing.map((x) => x.label) });
  const clean = {};
  for (const x of f.fields) {
    const v = ans[x.key];
    if (v == null || String(v).trim() === '') continue;
    if (x.type === 'number' && isNaN(Number(v))) return fail(res, 400, `「${x.label}」需填数字`);
    clean[x.key] = String(v).trim().slice(0, 500);
  }
  const prev = (f.responses || []).find((r) => r.userId === u.id);
  if (prev) { prev.answers = clean; prev.at = now(); prev.deptId = u.deptId; }
  else f.responses.push({ userId: u.id, deptId: u.deptId, answers: clean, at: now() });
  addLog({ ...u, ip: ipOf(req) }, 'submit', 'form', f, [{ field: 'answers', label: '回执', old: prev ? '已提交过' : '', new: '已更新' }], prev ? '修改收集表回执' : '提交收集表回执');
  store.save();
  ok(res, publicForm(u, f, false));
});
route('GET', '/api/forms/:id/responses', async (req, res, ctx) => {
  const u = ctx.user;
  const f = db().forms.find((x) => x.id === ctx.params.id);
  if (!f) return fail(res, 404, '收集表不存在');
  if (!canManageForm(u, f)) { denyLog(req, u, '查看收集表回执', f.id); return fail(res, 403, '你无权查看该收集表汇总'); }
  ok(res, publicForm(u, f, true));
});
route('GET', '/api/export/forms/:id.csv', async (req, res, ctx) => {
  const u = ctx.user;
  const f = db().forms.find((x) => x.id === ctx.params.id);
  if (!f) return fail(res, 404, '收集表不存在');
  if (!canManageForm(u, f)) { denyLog(req, u, '导出收集表', f.id); return fail(res, 403, '你无权导出该收集表'); }
  let out = `# 导出人：${u.name}｜${now()}｜收集表：${f.title}｜回执 ${f.responses.length} 份\r\n`;
  out += csvLine(['提交人', '部门', '提交时间', ...f.fields.map((x) => x.label)]);
  for (const r of f.responses) out += csvLine([userName(r.userId), deptName(r.deptId), r.at.slice(0, 16).replace('T', ' '), ...f.fields.map((x) => r.answers[x.key] || '')]);
  addLog({ ...u, ip: ipOf(req) }, 'export', 'form', f, [], `导出收集表回执 ${f.responses.length} 份`);
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="form-${f.id}-${today()}.csv"` });
  res.end('\ufeff' + out);
});

/* ---- 全局搜索 ---- */
route('GET', '/api/search', async (req, res, ctx) => {
  const u = ctx.user;
  const k = String(ctx.query.q || '').trim().toLowerCase();
  if (!k) return ok(res, { tasks: [], files: [], notices: [] });
  const tasks = db().tasks.filter((t) => canSeeTask(u, t) && (t.title + t.desc + t.remark).toLowerCase().includes(k)).slice(0, 10).map((t) => ({ id: t.id, title: t.title, dept: deptName(t.deptId) }));
  const files = db().files.filter((f) => canSeeFile(u, f) && f.name.toLowerCase().includes(k)).slice(0, 10).map((f) => ({ id: f.id, name: f.name, folder: f.folder }));
  const notices = db().notices.filter((n) => canSeeNotice(u, n) && n.title.toLowerCase().includes(k)).slice(0, 10).map((n) => ({ id: n.id, title: n.title }));
  ok(res, { tasks, files, notices });
});

/* ---------------- 周报 / 月复盘 自动推送 ---------------- */
function weekKey(d) {
  const t = new Date(d.getTime());
  t.setHours(0, 0, 0, 0);
  t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7));
  const week1 = new Date(t.getFullYear(), 0, 4);
  return `${t.getFullYear()}-W${String(1 + Math.round(((t - week1) / DAY - 3 + ((week1.getDay() + 6) % 7)) / 7)).padStart(2, '0')}`;
}
function buildWeeklyReport() {
  const d = db();
  const tasks = d.tasks.filter((t) => !t.archived);
  const done = tasks.filter((t) => t.status === 'done').length;
  const doing = tasks.filter((t) => t.status === 'doing').length;
  const overdue = tasks.filter((t) => t.status !== 'done' && t.due < today()).length;
  const l1 = tasks.filter((t) => t.taskLevel === 'L1' && t.status !== 'done').length;
  const units = [
    { id: 'D0', name: '办公室', office: true },
    ...d.centers.map((c) => ({ id: c.id, name: c.name, center: true })),
    ...d.depts.filter((x) => x.id !== 'D0').map((x) => ({ id: x.id, name: x.name, dept: true })),
  ];
  const centers = units.map((c) => {
    const list = tasks.filter((t) => (c.office ? t.deptId === 'D0' : c.center ? t.centerId === c.id : t.deptId === c.id));
    const dn = list.filter((t) => t.status === 'done').length;
    const risk = list.filter((t) => t.status !== 'done' && (t.due < today() || (t.taskLevel === 'L1' && daysBetween(t.due, today()) <= 3)));
    return {
      id: c.id, name: c.name, total: list.length, done: dn, pct: list.length ? Math.round((dn / list.length) * 100) : 0,
      note: risk.length ? `${risk.length} 项存在延期风险：${risk.slice(0, 2).map((t) => t.title).join('、')}` : `在办 ${list.filter((t) => t.status === 'doing').length} 项，节奏正常`,
    };
  });
  const risks = tasks.filter((t) => t.status !== 'done' && (t.due < today() || (t.taskLevel === 'L1' && daysBetween(t.due, today()) <= 3)))
    .slice(0, 5).map((t) => `${t.title}（${t.due}，${TLEVEL[t.taskLevel]}，${(t.assignees || []).map(userName).join('、')}）`);
  const wk = d.weekly.byCenter || {};
  const officeWk = (d.weekly.byDept || {}).D0 || {};
  const next = [
    `办公室：第 3 周「${officeWk.w3 || '统筹周工作表与全社督办'}」；第 4 周「${officeWk.w4 || '完成月度绩效与档案归档'}」`,
    ...d.centers.map((c) => {
      const x = (wk[c.id] || {});
      return `${c.name}：第 3 周「${x.w3 || '按中心周工作表推进'}」；第 4 周「${x.w4 || '完成阶段复盘'}」`;
    }),
  ];
  return {
    title: `话艺社 ${weekKey(new Date())} 工作周报`,
    period: `${addDaysStr(today(), -6)} 至 ${today()}`,
    generatedAt: now(),
    intro: `本周全社在办任务 ${tasks.length} 项，已完成 ${done} 项，进行中 ${doing} 项，一级响应在办 ${l1} 项，逾期 ${overdue} 项。整体完成率 ${tasks.length ? Math.round((done / tasks.length) * 100) : 0}%。`,
    centers, risks: risks.length ? risks : ['本周无重大延期风险。'], next,
    signature: '本报告由系统根据工作进度表、项目节点与会议行动项自动生成，数据截至生成时刻。',
  };
}
function weeklyNoticeBody(r) {
  return [r.intro, ...r.centers.map((c) => `${c.name}：完成 ${c.done}/${c.total}（${c.pct}%）｜${c.note}`), `风险提示：${r.risks.join('；')}`].join('\n');
}
route('POST', '/api/report/weekly', async (req, res, ctx) => {
  if (!isTop(ctx.user)) return fail(res, 403, '仅主席与办公室主任可生成周报');
  const r = buildWeeklyReport();
  db().weeklyReport = r;
  const n = {
    id: store.nextId('notices', 'N'), title: r.title, body: weeklyNoticeBody(r), scope: 'all', centerId: null, deptId: null,
    fromId: ctx.user.id, at: now(), pinned: false, requireAck: false, reads: [], section: 'general', public: true, auto: 'weekly',
  };
  db().notices.unshift(n);
  db().settings.lastWeeklyPush = weekKey(new Date());
  pushNotice(db().users.filter((x) => x.status === 'active' && !isVisitor(x)).map((x) => x.id), '社团周报已发布', r.title, 'weekly', 'weekly');
  addLog({ ...ctx.user, ip: ipOf(req) }, 'create', 'weeklyReport', { id: '', name: r.title }, [], '生成并发布社团周报');
  store.save();
  ok(res, { report: r, notice: n });
});
function tickJobs() {
  const d = db();
  const nowD = new Date();
  const isMonday = nowD.getDay() === 1;
  const isFirst = nowD.getDate() === 1;
  if (isMonday && nowD.getHours() >= 8 && d.settings.lastWeeklyPush !== weekKey(nowD)) {
    const r = buildWeeklyReport();
    d.weeklyReport = r;
    const targets = d.users.filter((x) => x.status === 'active' && (isTop(x) || x.role === 'center' || x.role === 'deputy')).map((x) => x.id);
    pushNotice(targets, '请填写本周工作', '办公室填写全社每周重点，各中心主任填写中心周工作表；系统已同步生成本周社团周报。', 'weekly-fill', 'weekly');
    pushNotice(d.users.filter((x) => x.status === 'active' && !isVisitor(x)).map((x) => x.id), '社团周报已生成', r.title, 'weekly', 'weekly');
    d.settings.lastWeeklyPush = weekKey(nowD);
    addLog(null, 'create', 'weeklyReport', { id: '', name: r.title }, [], '周一 08:00 自动生成并推送周报');
    store.save();
  }
  const thisMonth = today().slice(0, 7);
  if (isFirst && nowD.getHours() >= 8 && d.settings.lastMonthlyPush !== thisMonth) {
    const targets = d.users.filter((x) => x.status === 'active' && (isTop(x) || x.role === 'center' || x.role === 'deputy' || x.level === 3)).map((x) => x.id);
    pushNotice(targets, '请提交本月工作复盘', `请各部门负责人在 ${thisMonth} 结束前完成月复盘，并更新工作进度表。`, 'monthly', 'monthly');
    d.settings.lastMonthlyPush = thisMonth;
    store.save();
  }
}
function startScheduler() {
  setInterval(tickJobs, 30 * 60 * 1000);
  setTimeout(tickJobs, 3000);
}
route('POST', '/api/internal/import', async (req, res, ctx) => {
  const key = String(process.env.IMPORT_SECRET || '');
  if (!key) return fail(res, 503, '未配置 IMPORT_SECRET');
  if (String(req.headers['x-import-key'] || '') !== key) return fail(res, 403, '导入密钥不正确');
  const doc = ctx.body;
  if (!doc || !Array.isArray(doc.users) || !Array.isArray(doc.tasks)) return fail(res, 400, '不是有效的 OA 数据快照');
  store.replace(doc);
  await store.flushNow();
  ok(res, { users: doc.users.length, tasks: doc.tasks.length, importedAt: now() });
});
route('GET', '/api/internal/cron', async (req, res) => {
  const secret = String(process.env.CRON_SECRET || '');
  if (!secret) return fail(res, 503, '未配置 CRON_SECRET');
  if (String(req.headers['x-cron-key'] || '') !== secret) return fail(res, 403, '定时任务密钥不正确');
  tickJobs();
  await store.flushNow();
  ok(res, { ranAt: now() });
});
function matchRoute(method, pathname) {
  const key = `${method} ${pathname}`;
  if (api[key]) return { handler: api[key], params: {} };
  for (const k of Object.keys(api)) {
    const [m, pat] = k.split(' ');
    if (m !== method) continue;
    const names = [];
    const re = new RegExp('^' + pat.replace(/:[A-Za-z]+/g, (s) => { names.push(s.slice(1)); return '([^/]+)'; }) + '$');
    const hit = pathname.match(re);
    if (hit) {
      const params = {};
      names.forEach((n, i) => { params[n] = decodeURIComponent(hit[i + 1]); });
      return { handler: api[k], params };
    }
  }
  return null;
}

const STATIC = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', ico: 'image/x-icon', webmanifest: 'application/manifest+json; charset=utf-8' };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      chunks.push(chunk);
      total += chunk.length;
      if(total > MAX_BODY){
        reject(Object.assign(new Error('请求体过大'), {code:413}));
        req.destroy();
        return;
      }
    });
    req.on('end', ()=>{
      const rawBuf = Buffer.concat(chunks);
      if(rawBuf.length === 0){
        return resolve({});
      }
      try{
        const rawStr = rawBuf.toString('utf8');
        resolve(JSON.parse(rawStr));
      }catch(err){
        resolve({_raw: rawBuf.toString('utf8')});
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(url.pathname);
  const r = matchRoute(req.method, pathname);
  if (r) {
    try {
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req);
      const query = Object.fromEntries(url.searchParams.entries());
      const user = authUser(req);
      const openPaths = ['/api/auth/login', '/api/register', '/api/public/org', '/api/health', '/api/internal/cron', '/api/internal/import'];
      if (!user && !openPaths.includes(pathname)) return fail(res, 401, '请先登录');
      const ctx = { user, body, query, params: r.params, req };
      await r.handler(req, res, ctx);
    } catch (e) {
      console.error('[api]', pathname, e);
      if (!res.headersSent) fail(res, e.code === 413 ? 413 : 500, e.code === 413 ? '请求体过大（上限 40MB）' : '服务器内部错误');
    }
    return;
  }
  // 静态资源
  let file = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (file.includes('..')) { res.writeHead(400); return res.end('bad path'); }
  const full = path.join(PUBLIC_DIR, file);
  if (fs.existsSync(full) && fs.statSync(full).isFile()) {
    const ext = (file.split('.').pop() || '').toLowerCase();
    res.writeHead(200, { 'Content-Type': STATIC[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    return res.end(fs.readFileSync(full));
  }
  res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<h1>404</h1><p>页面不存在，返回 <a href="/">首页</a></p>');
});

async function main() {
  await store.init();
  server.listen(PORT, HOST, () => {
    console.log('===========================================');
    console.log('  黄冈师范学院传媒与影视学院话艺社 · 协同办公系统 v3.1 已启动');
    console.log(`  监听： http://${HOST}:${PORT}`);
    console.log(`  存储： ${store.DATABASE_URL ? 'PostgreSQL' : '本地 JSON'}`);
    console.log(`  文件： ${r2.enabled() ? 'Cloudflare R2' : REQUIRE_R2 ? '未配置 R2（生产环境上传将返回 503）' : '本地 data/files'}`);
    console.log(`  初始密码： ${store.INIT_PW}（首次登录需修改）`);
    console.log('===========================================');
    startScheduler();
  });
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] 收到 ${signal}，保存数据后退出…`);
  const timer = setTimeout(() => process.exit(1), 8000);
  timer.unref();
  server.close(async () => {
    try { await store.close(); } catch (e) { console.error('[server] 关闭存储失败', e.message); }
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

main().catch((e) => {
  console.error('[server] 启动失败：' + e.message);
  process.exit(1);
});



