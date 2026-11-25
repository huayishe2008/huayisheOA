'use strict';
/**
 * 数据层：JSON 快照 + 可选 PostgreSQL 持久化 + 种子数据（话艺社 OA v3）
 * 默认本地 JSON；配置 DATABASE_URL 后自动落库，容器重启不丢数据。
 * 密码 scrypt 加盐；token 密钥优先 OA_SECRET / JWT_SECRET，其次数据库 meta，最后 data/secret.txt
 */
require('./lib/env');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const DATA_DIR = process.env.OA_DATA_DIR ? path.resolve(process.env.OA_DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SECRET_FILE = path.join(DATA_DIR, 'secret.txt');
const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_CONNECTION_STRING || '';
const STATE_ID = process.env.OA_STATE_ID || 'huayishe-oa-v3';
const STORE_STRICT = process.env.OA_STORE_STRICT === '1' || process.env.NODE_ENV === 'production';

/** Neon 等托管 PostgreSQL 默认要求 SSL；显式 PGSSLMODE 优先。 */
function needsSsl() {
  const mode = String(process.env.PGSSLMODE || '').toLowerCase();
  if (mode === 'disable') return false;
  if (mode === 'require' || mode === 'verify-ca' || mode === 'verify-full') return true;
  if (!DATABASE_URL) return false;
  if (/sslmode=(require|verify-ca|verify-full)/i.test(DATABASE_URL)) return true;
  try {
    const host = new URL(DATABASE_URL).hostname.toLowerCase();
    if (host.endsWith('.neon.tech')) return true;
  } catch {}
  return false;
}

function ensureDir(p) { if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true }); }
ensureDir(DATA_DIR);
ensureDir(path.join(DATA_DIR, 'files'));

const pad = (n) => String(n).padStart(2, '0');
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function nowIso() { return new Date().toISOString(); }

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return `scrypt:${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  try {
    const [alg, salt, hash] = String(stored).split(':');
    if (alg !== 'scrypt') return false;
    const calc = crypto.scryptSync(String(pw), salt, 32).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(calc, 'hex'));
  } catch { return false; }
}
function secret() {
  const envSecret = process.env.OA_SECRET || process.env.JWT_SECRET;
  if (envSecret) return String(envSecret).trim();
  if (db && db.meta && db.meta.tokenSecret) return db.meta.tokenSecret;
  let s = '';
  try { if (fs.existsSync(SECRET_FILE)) s = fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch {}
  if (!s) s = crypto.randomBytes(32).toString('hex');
  if (db && db.meta) { db.meta.tokenSecret = s; save(); }
  else { try { fs.writeFileSync(SECRET_FILE, s, 'utf8'); } catch {} }
  return s;
}

/* ---------------- 组织架构 ---------------- */
const CENTERS = [
  { id: 'CT1', name: '融合媒体中心', chairId: 'U5', viceIds: ['U6'], duty: '媒体矩阵运营、主持与配音' },
  { id: 'CT2', name: '策划演艺中心', chairId: 'U9', viceIds: ['U10'], duty: '前期统筹、协调对接、落地执行' },
  { id: 'CT3', name: '科研创新中心', chairId: 'U12', viceIds: ['U13'], duty: '学术与竞赛统筹、路演汇报' },
];
const DEPTS = [
  { id: 'D0', name: '办公室', centerId: null, duty: '常务办公机构 · 署理社团任务：资料归档、通知传达、绩效考核、经费管理、指导各中心' },
  { id: 'D1', name: '视听部', centerId: 'CT1', duty: '视听制作' },
  { id: 'D2', name: '宣发部', centerId: 'CT1', duty: '媒体运营' },
  { id: 'D3', name: '活动部', centerId: 'CT2', duty: '组织活动' },
  { id: 'D4', name: '策划部', centerId: 'CT2', duty: '方案策划' },
  { id: 'D5', name: '技术部', centerId: 'CT3', duty: '技术支持' },
  { id: 'D6', name: '竞赛部', centerId: 'CT3', duty: '比赛申报' },
];
const GROUPS = [
  { id: 'G1', name: '文脉新声', centerId: null, note: '独立临时跨部门项目组' },
  { id: 'G2', name: '智慧推普', centerId: null, note: '独立临时跨部门项目组' },
  { id: 'G3', name: '国际传播', centerId: null, note: '独立临时跨部门项目组' },
  { id: 'G4', name: '东垸薪筑', centerId: null, note: '独立临时跨部门项目组' },
];

/** 管理委员会：仅用于架构展示，不单独设机构；实际部署为 办公室 + 三中心 + 六部门 */
const COMMITTEE = [
  { role: '主席（社长）', userId: 'U2' },
  { role: '秘书长（办公室主任）', userId: 'U3' },
  { role: '常委（办公室副主任）', userId: 'U4' },
  { role: '委员（中心主任）', userIds: ['U5', 'U9', 'U12'] },
];

const INIT_PW = 'Oa@123456';
function mkUser(id, username, name, title, level, deptId, centerId, extra = {}) {
  return {
    id, username, name, title, level, deptId: deptId || null, centerId: centerId || null,
    role: extra.role || (level === 0 ? 'visitor' : level === 1 ? 'admin' : level === 2 ? 'center' : 'dept'),
    status: 'active', mustChangePassword: true,
    password: hashPassword(INIT_PW),
    phone: extra.phone || '', email: extra.email || '',
    avatar: extra.avatar || '#004098',
    createdAt: '2026-10-08T02:00:00.000Z', lastLoginAt: null, logsReadAt: null,
  };
}
const USERS = [
  mkUser('U1', 'zhoudonglin', '周东霖', '荣誉社长', 2, 'D0', null, { avatar: '#123a63', role: 'honor' }),
  mkUser('U2', 'libaiye', '李柏叶', '社长（主席）', 1, 'D0', null, { avatar: '#004098', role: 'chair' }),
  mkUser('U3', 'luoyu', '罗宇', '办公室主任（秘书长）', 1, 'D0', null, { avatar: '#1E6FD9', role: 'office' }),
  mkUser('U4', 'zhuruijia', '朱瑞佳', '办公室副主任（常委）', 1, 'D0', null, { avatar: '#2f6fbf', role: 'deputy' }),
  mkUser('U5', 'lexiaoshuang', '乐小双', '融合媒体中心主任', 2, null, 'CT1', { avatar: '#0b6b5f', role: 'center' }),
  mkUser('U6', 'limuyang', '李沐阳', '融合媒体中心副主任', 2, null, 'CT1', { avatar: '#158a7b', role: 'center' }),
  mkUser('U7', 'zhangwanyi', '张婉怡', '视听部部长', 3, 'D1', 'CT1', { avatar: '#3b7f6f', role: 'dept' }),
  mkUser('U8', 'xiaxiaoxi', '夏晓稀', '宣发部部长', 3, 'D2', 'CT1', { avatar: '#4f8ab0', role: 'dept' }),
  mkUser('U9', 'liuyahe', '刘雅赫', '策划演艺中心主任', 2, null, 'CT2', { avatar: '#8a5a2b', role: 'center' }),
  mkUser('U10', 'chenhuiping', '陈慧萍', '策划演艺中心副主任（代理）·活动部部长', 2, 'D3', 'CT2', { avatar: '#a8722f', role: 'center' }),
  mkUser('U11', 'wuruiqi', '吴芮绮', '策划部部长', 3, 'D4', 'CT2', { avatar: '#b07c3a', role: 'dept' }),
  mkUser('U12', 'zhangzixuan', '张子轩', '科研创新中心主任', 1, null, 'CT3', { avatar: '#4a4f9b', role: 'center' }),
  mkUser('U13', 'chenzeqing', '陈泽晴', '科研创新中心副主任', 2, null, 'CT3', { avatar: '#5b62b5', role: 'center' }),
  mkUser('U14', 'zhuzelin', '朱泽霖', '技术部部长', 3, 'D5', 'CT3', { avatar: '#6a6fc4', role: 'dept' }),
  mkUser('U15', 'fuchenglin', '付承琳', '竞赛部部长', 3, 'D6', 'CT3', { avatar: '#7d81cf', role: 'dept' }),
  mkUser('U16', 'visitor', '访客', '访客账号', 0, null, null, { avatar: '#8C8C8C', role: 'visitor' }),
];

const PROJECTS = [
  { id: 'P1', name: '东垸薪筑·古村落影像志', deptId: 'D6', centerId: 'CT3', groupId: 'G4', ownerId: 'U12', type: 'contest', color: '#004098', template: ['遴选', '申报', '备赛', '路演汇报', '结果归档'], start: '2026-10-12', due: '2026-12-20', budget: 18000, spent: 6420, tags: ['拍摄', '比赛'], status: 'doing', desc: '以黄冈东垸村为对象，完成纪录短片与图文专题，用于乡村振兴类比赛申报。' },
  { id: 'P2', name: '校运会融媒体报道', deptId: 'D1', centerId: 'CT1', groupId: null, ownerId: 'U5', type: 'shoot', color: '#1E6FD9', template: ['脚本', '分镜', '拍摄', '素材整理', '剪辑', '审片', '宣发'], start: '2026-11-05', due: '2026-11-30', budget: 12000, spent: 9880, tags: ['拍摄', '运营'], status: 'doing', desc: '校运会三机位拍摄 + 当日短视频矩阵发布。' },
  { id: 'P3', name: '秋季迎新晚会', deptId: 'D3', centerId: 'CT2', groupId: null, ownerId: 'U9', type: 'connect', color: '#2E8B47', template: ['前期统筹', '沟通对接', '方案确认', '落地执行', '复盘'], start: '2026-11-10', due: '2026-12-15', budget: 26000, spent: 11300, tags: ['对接'], status: 'doing', desc: '与校团委、赞助方对接场地与物料，统筹晚会落地。' },
  { id: 'P4', name: '国际传播短视频专栏', deptId: 'D2', centerId: 'CT1', groupId: 'G3', ownerId: 'U6', type: 'operate', color: '#C9922E', template: ['选题', '拍摄', '翻译校对', '发布', '数据复盘'], start: '2026-11-18', due: '2026-12-28', budget: 9000, spent: 2100, tags: ['运营', '科研'], status: 'doing', desc: '面向海外平台的双语短视频专栏，月更 4 条。' },
];

function task(o) {
  return Object.assign({
    id: '', projectId: null, deptId: 'D1', centerId: 'CT1', title: '', desc: '', location: '',
    start: todayStr(), due: todayStr(), progress: 0, status: 'todo', taskLevel: 'normal', stars: 2,
    remark: '', assignees: [], assigneeId: null, milestone: false, locked: false,
    createdBy: 'U3', updatedBy: 'U3', createdAt: '2026-11-20T02:00:00.000Z', updatedAt: '2026-11-20T02:00:00.000Z',
    aiSource: false,
  }, o, { centerId: o.centerId || (DEPTS.find((d) => d.id === o.deptId) || {}).centerId || null, assigneeId: (o.assignees || [])[0] || null });
}
const TASKS = [
  task({ id: 'T1', projectId: 'P1', deptId: 'D6', title: '东垸薪筑申报材料定稿', desc: '汇总遴选结果，形成最终申报名单与作品说明。', location: '中国湖北省黄冈市黄州区', start: '2026-11-18', due: '2026-11-26', progress: 60, status: 'doing', taskLevel: 'L1', stars: 5, assignees: ['U12', 'U15'], remark: '一级响应，社长与办公室同步督办', createdBy: 'U12', updatedBy: 'U15' }),
  task({ id: 'T2', projectId: 'P1', deptId: 'D6', title: '项目组遴选答辩组织', desc: '组织文脉新声、智慧推普、国际传播、东垸薪筑四组答辩。', location: '中国湖北省黄冈市黄州区', start: '2026-11-10', due: '2026-11-16', progress: 100, status: 'done', taskLevel: 'L2', stars: 4, assignees: ['U15'], createdBy: 'U12', updatedBy: 'U15' }),
  task({ id: 'T3', projectId: 'P1', deptId: 'D5', title: '中期汇报视频初剪', desc: '3 分钟成片，含字幕与配乐，按比赛规格输出。', location: '中国湖北省黄冈市黄州区', start: '2026-11-20', due: '2026-12-03', progress: 35, status: 'doing', taskLevel: 'L1', stars: 5, assignees: ['U14', 'U7'], createdBy: 'U12', updatedBy: 'U14' }),
  task({ id: 'T4', projectId: 'P1', deptId: 'D5', title: '古村落素材归档与命名规范', desc: '按拍摄日期与场景建立目录，统一命名。', start: '2026-11-12', due: '2026-11-20', progress: 100, status: 'done', taskLevel: 'L3', stars: 2, assignees: ['U14'], createdBy: 'U14', updatedBy: 'U14' }),
  task({ id: 'T5', projectId: 'P2', deptId: 'D1', title: '校运会开幕式三机位拍摄', desc: '主机位、侧机位、游机位分工，含航拍。', location: '中国湖北省黄冈市黄州区·校体育场', start: '2026-11-21', due: '2026-11-23', progress: 100, status: 'done', taskLevel: 'L2', stars: 3, assignees: ['U7', 'U14'], createdBy: 'U7', updatedBy: 'U7' }),
  task({ id: 'T6', projectId: 'P2', deptId: 'D1', title: '赛事集锦剪辑与审片', desc: '当日集锦 1 条 + 精彩瞬间 3 条，需中心副主任审片。', start: '2026-11-24', due: '2026-11-27', progress: 45, status: 'doing', taskLevel: 'L2', stars: 3, assignees: ['U7'], createdBy: 'U7', updatedBy: 'U7' }),
  task({ id: 'T7', projectId: 'P2', deptId: 'D2', title: '校运会话题矩阵发布', desc: '微博/视频号/抖音三端同步，含话题词与封面。', start: '2026-11-20', due: '2026-11-25', progress: 80, status: 'doing', taskLevel: 'L3', stars: 3, assignees: ['U8'], createdBy: 'U8', updatedBy: 'U8' }),
  task({ id: 'T8', projectId: 'P2', deptId: 'D2', title: '赛事数据复盘表', desc: '阅读量、完播率、涨粉数据汇总。', start: '2026-11-28', due: '2026-12-02', progress: 0, status: 'todo', taskLevel: 'normal', stars: 2, assignees: ['U8'], createdBy: 'U8', updatedBy: 'U8' }),
  task({ id: 'T9', projectId: 'P3', deptId: 'D3', title: '迎新晚会场地与物料对接', desc: '与校团委、赞助方确认场地、灯光、物料清单。', location: '中国湖北省黄冈市黄州区·大学生活动中心', start: '2026-11-15', due: '2026-11-24', progress: 90, status: 'doing', taskLevel: 'L2', stars: 4, assignees: ['U10'], remark: '等赞助方最终确认物料规格', createdBy: 'U10', updatedBy: 'U10' }),
  task({ id: 'T10', projectId: 'P3', deptId: 'D4', title: '晚会流程与节目单定稿', desc: '含串场词、节目顺序、时长控制。', start: '2026-11-22', due: '2026-12-01', progress: 30, status: 'doing', taskLevel: 'L3', stars: 3, assignees: ['U11'], createdBy: 'U11', updatedBy: 'U11' }),
  task({ id: 'T11', projectId: 'P3', deptId: 'D3', title: '晚会现场执行与调度', desc: '按流程表执行，含催场与应急。', location: '中国湖北省黄冈市黄州区·大学生活动中心', start: '2026-12-10', due: '2026-12-15', progress: 0, status: 'todo', taskLevel: 'L2', stars: 4, assignees: ['U10', 'U9'], createdBy: 'U9', updatedBy: 'U9' }),
  task({ id: 'T12', projectId: 'P4', deptId: 'D2', title: '海外平台双语短视频第 1 期', desc: '选题：校园非遗；中英双语字幕。', start: '2026-11-18', due: '2026-11-28', progress: 55, status: 'doing', taskLevel: 'L3', stars: 3, assignees: ['U8', 'U6'], createdBy: 'U6', updatedBy: 'U8' }),
  task({ id: 'T13', projectId: 'P4', deptId: 'D1', title: '双语字幕校对', desc: '术语统一，配音节奏对齐。', start: '2026-11-25', due: '2026-12-02', progress: 0, status: 'todo', taskLevel: 'normal', stars: 2, assignees: ['U6'], createdBy: 'U6', updatedBy: 'U6' }),
  task({ id: 'T14', projectId: null, deptId: 'D0', title: '11 月全社工作统计与绩效数据', desc: '汇总各部门任务量与完成率，形成月报。', start: '2026-11-24', due: '2026-11-30', progress: 40, status: 'doing', taskLevel: 'L2', stars: 4, assignees: ['U3', 'U4'], createdBy: 'U3', updatedBy: 'U3' }),
  task({ id: 'T15', projectId: null, deptId: 'D0', title: '话艺社章程与资料归档', desc: '历史文件按年度归档，建立目录索引。', start: '2026-11-10', due: '2026-11-19', progress: 100, status: 'done', taskLevel: 'normal', stars: 2, assignees: ['U4'], createdBy: 'U4', updatedBy: 'U4' }),
  task({ id: 'T16', projectId: 'P1', deptId: 'D6', title: '比赛结果跟踪与归档', desc: '结果公布后 3 个工作日内归档。', start: '2026-12-18', due: '2026-12-20', progress: 0, status: 'todo', taskLevel: 'L3', stars: 3, assignees: ['U15'], milestone: true, createdBy: 'U15', updatedBy: 'U15' }),
];

const DEPS = [
  { id: 'DP1', taskId: 'T3', predId: 'T4' },
  { id: 'DP2', taskId: 'T1', predId: 'T2' },
  { id: 'DP3', taskId: 'T2', predId: 'T16' },
  { id: 'DP4', taskId: 'T6', predId: 'T5' },
  { id: 'DP5', taskId: 'T7', predId: 'T5' },
  { id: 'DP6', taskId: 'T8', predId: 'T7' },
  { id: 'DP7', taskId: 'T19', predId: 'T10' },
].filter((d) => TASKS.some((t) => t.id === d.taskId) && TASKS.some((t) => t.id === d.predId));

const WEEKLY = {
  month: '2026-11',
  byDept: {
    D0: { w1: '完成 11 月绩效数据口径统一', w2: '章程与历史资料归档收尾', w3: '迎新晚会经费初审', w4: '全社工作月报汇总' },
  },
  byCenter: {
    CT1: { w1: '校运会三机位拍摄与素材归档', w2: '赛事集锦剪辑、审片与矩阵发布', w3: '东垸薪筑中期汇报视频初剪', w4: '双语字幕校对与专栏排期' },
    CT2: { w1: '迎新晚会场地对接', w2: '物料清单与赞助确认', w3: '现场执行方案演练', w4: '晚会现场调度与复盘' },
    CT3: { w1: '四组遴选答辩', w2: '申报材料定稿', w3: '路演汇报排练与技术保障', w4: '比赛结果跟踪' },
  },
};

const NOTICES = [
  { id: 'N1', title: '关于 2026 年秋季迎新晚会筹备分工的通知', body: '迎新晚会定于 12 月 15 日举行，请策划演艺中心牵头，融合媒体中心负责现场拍摄与直播，办公室负责经费与物料流程。', scope: 'all', centerId: null, deptId: null, fromId: 'U2', at: '2026-11-20T03:10:00.000Z', pinned: true, requireAck: true, reads: ['U3', 'U5', 'U9'] },
  { id: 'N2', title: '东垸薪筑申报材料本周四前定稿', body: '一级响应任务，社长与办公室同步督办，请竞赛部与技术部按时交付。', scope: 'center', centerId: 'CT3', deptId: null, fromId: 'U12', at: '2026-11-24T01:20:00.000Z', pinned: true, requireAck: false, reads: [] },
  { id: 'N3', title: '视听部设备借用登记提醒', body: '本周起借用设备需在系统登记，归还时检查存储卡素材。', scope: 'dept', centerId: 'CT1', deptId: 'D1', fromId: 'U7', at: '2026-11-23T06:00:00.000Z', pinned: false, requireAck: false, reads: [] },
  { id: 'N4', title: '11 月工作统计填报说明', body: '请各部门在本月底前完成工作进度填报表更新，逾期任务将自动提醒上级。', scope: 'all', centerId: null, deptId: null, fromId: 'U3', at: '2026-11-22T02:00:00.000Z', pinned: false, requireAck: false, reads: ['U5'] },
  { id: 'N5', title: '财务公开｜迎新晚会物料用款（10 月）', body: '经主席、办公室主任及各中心主任联签通过，迎新晚会物料预付款 ¥5,200 已支付，凭证编号 CW-2026-011。', scope: 'all', centerId: null, deptId: null, fromId: 'U3', at: '2026-11-18T02:00:00.000Z', pinned: false, requireAck: false, reads: [], section: 'finance' },
];

const FILES = [
  { id: 'F1', name: '话艺社章程（2026 修订）.pdf', deptId: 'D0', centerId: null, projectId: null, folder: '办公室/制度', visibility: 'all', size: 186000, ext: 'pdf', uploaderId: 'U3', at: '2026-10-12T02:00:00.000Z', downloadCount: 3 },
  { id: 'F2', name: '视听部拍摄器材清单.xlsx', deptId: 'D1', centerId: 'CT1', projectId: null, folder: '视听部/器材', visibility: 'dept', size: 24000, ext: 'xlsx', uploaderId: 'U7', at: '2026-11-06T02:00:00.000Z', downloadCount: 5 },
  { id: 'F3', name: '东垸薪筑-分镜脚本-v2.pdf', deptId: 'D6', centerId: 'CT3', projectId: 'P1', folder: '项目/东垸薪筑', visibility: 'project', size: 920000, ext: 'pdf', uploaderId: 'U15', at: '2026-11-18T02:00:00.000Z', downloadCount: 2 },
  { id: 'F4', name: '2026 年度经费预算表.xlsx', deptId: 'D0', centerId: null, projectId: null, folder: '办公室/经费', visibility: 'level1', size: 56000, ext: 'xlsx', uploaderId: 'U4', at: '2026-10-20T02:00:00.000Z', downloadCount: 1 },
];

const APPROVALS = [
  {
    id: 'A1', type: 'leave', title: '请假申请（11/27 校内拍摄）', applicantId: 'U7', deptId: 'D1', centerId: 'CT1',
    fields: { 请假类型: '事假', 起止时间: '2026-11-27 全天', 事由: '校内拍摄跟组' },
    amount: 0, steps: [{ byId: 'U3', role: 'office', status: 'pending' }], status: 'pending', createdAt: '2026-11-23T03:00:00.000Z',
    trail: [{ byId: 'U7', at: '2026-11-23T03:00:00.000Z', action: 'submit', note: '提交申请' }],
  },
  {
    id: 'A2', type: 'expense', title: '经费报销（校运会器材租赁）', applicantId: 'U7', deptId: 'D1', centerId: 'CT1',
    fields: { 报销事由: '校运会器材租赁', 金额明细: '租金 1200 元，押金 300 元', 有无发票: '有（电子发票 2 张）' },
    amount: 1200, steps: [
      { byId: 'U5', role: 'center', status: 'pending' }, { byId: 'U2', role: 'chair', status: 'pending' },
      { byId: 'U3', role: 'office', status: 'pending' }, { byId: 'U9', role: 'center', status: 'pending' }, { byId: 'U12', role: 'center', status: 'pending' },
    ], status: 'pending', createdAt: '2026-11-21T05:30:00.000Z',
    trail: [{ byId: 'U7', at: '2026-11-21T05:30:00.000Z', action: 'submit', note: '提交申请' }],
  },
  {
    id: 'A3', type: 'payment', title: '用款申请（迎新晚会物料预付）', applicantId: 'U10', deptId: 'D3', centerId: 'CT2',
    fields: { 用款用途: '迎新晚会物料预付', 收款方: '校印刷厂', 预计支出: '5200 元' },
    amount: 5200, steps: [
      { byId: 'U9', role: 'center', status: 'approved' }, { byId: 'U2', role: 'chair', status: 'pending' },
      { byId: 'U3', role: 'office', status: 'pending' }, { byId: 'U5', role: 'center', status: 'pending' }, { byId: 'U12', role: 'center', status: 'pending' },
    ], status: 'pending', createdAt: '2026-11-20T01:10:00.000Z',
    trail: [
      { byId: 'U10', at: '2026-11-20T01:10:00.000Z', action: 'submit', note: '提交申请' },
      { byId: 'U9', at: '2026-11-20T06:00:00.000Z', action: 'approve', note: '中心确认，转主席与办公室' },
    ],
  },
  {
    id: 'A4', type: 'equipment', title: '拍摄设备申请（东垸村外拍）', applicantId: 'U14', deptId: 'D5', centerId: 'CT3',
    fields: { 设备名称: 'FX3 机身 + 24-70 镜头', 设备内容: '机身 2 台、镜头 2 支、三脚架 2 套、无线麦 2 套', 责任人: '朱泽霖', 活动: '东垸薪筑中期素材补拍', 日期: '2026-11-28', 地点: '黄冈市黄州区东垸村' },
    amount: 0, steps: [{ byId: 'U12', role: 'center', status: 'pending' }], status: 'pending', createdAt: '2026-11-24T02:00:00.000Z',
    trail: [{ byId: 'U14', at: '2026-11-24T02:00:00.000Z', action: 'submit', note: '提交设备申请' }],
  },
  {
    id: 'A5', type: 'signup', title: '报名申请（校运会融媒体报道·摄影）', applicantId: 'U11', deptId: 'D4', centerId: 'CT2',
    fields: { 活动: '校运会融媒体报道', 报名角色: '摄影助理', 联系方式: '137****9188' },
    amount: 0, steps: [{ byId: 'U5', role: 'owner', status: 'pending' }], status: 'pending', createdAt: '2026-11-24T06:00:00.000Z',
    trail: [{ byId: 'U11', at: '2026-11-24T06:00:00.000Z', action: 'submit', note: '报名参加' }],
  },
];

const LOGS = [
  { id: 'L1', at: '2026-11-24T01:12:00.000Z', userId: 'U3', userName: '罗宇', action: 'update', targetType: 'task', targetId: 'T14', targetName: '11 月全社工作统计与绩效数据', changes: [{ field: 'progress', label: '完成进度', old: 20, new: 40 }], reason: '月报数据核对完成一半', ip: '10.17.66.140' },
  { id: 'L2', at: '2026-11-23T09:40:00.000Z', userId: 'U15', userName: '付承琳', action: 'update', targetType: 'task', targetId: 'T1', targetName: '东垸薪筑申报材料定稿', changes: [{ field: 'due', label: '计划结束日期', old: '2026-11-24', new: '2026-11-26' }], reason: '等指导老师确认作品说明，顺延两天', ip: '10.17.66.140' },
];

const AI_PENDING = [
  {
    id: 'AI1', fromId: 'U14', at: '2026-11-24T07:00:00.000Z', raw: '下周三前完成东垸薪筑项目的中期汇报视频初剪，负责人朱泽霖，三级响应',
    draft: { title: '东垸薪筑中期汇报视频初剪', projectId: 'P1', deptId: 'D5', assignees: ['U14'], start: '2026-11-26', due: '2026-12-02', taskLevel: 'L3', stars: 3, location: '中国湖北省黄冈市黄州区' },
    status: 'pending',
  },
];

const REG_REQS = [
  { id: 'R1', name: '严佳慧', phone: '138****2043', email: 'yanjh@example.com', deptId: 'D1', note: '有剪辑基础，想进视听部', invite: '', at: '2026-11-22T03:00:00.000Z', status: 'pending' },
  { id: 'R2', name: '潘卓彦', phone: '139****7781', email: 'panzy@example.com', deptId: 'D2', note: '运营过公众号，申请宣发部', invite: '', at: '2026-11-23T07:20:00.000Z', status: 'pending' },
];

const CONTACTS = [
  {
    id: 'C1', type: 'contact', org: '校团委', person: '王老师', item: '迎新晚会场地与物料对接',
    progress: '场地已确认（大学生活动中心），物料清单已发赞助方，待签字确认', status: 'doing',
    nextFollow: '2026-11-27', projectId: 'P3', ownerId: 'U10', deptId: 'D3', centerId: 'CT2',
    note: '重点：LED 屏与音响由校方提供，需 12-10 前完成进场报备', createdBy: 'U10',
    at: '2026-11-15T02:00:00.000Z', updatedAt: '2026-11-24T03:10:00.000Z',
  },
  {
    id: 'C2', type: 'contact', org: '黄冈市文旅局', person: '张科长', item: '东垸村拍摄许可与素材授权',
    progress: '申请材料已递交，等待回执；村委已口头同意入村拍摄', status: 'doing',
    nextFollow: '2026-11-28', projectId: 'P1', ownerId: 'U12', deptId: 'D6', centerId: 'CT3',
    note: '授权书需写明仅用于乡村振兴大赛申报，不得商用', createdBy: 'U12',
    at: '2026-11-10T01:20:00.000Z', updatedAt: '2026-11-23T08:00:00.000Z',
  },
  {
    id: 'C3', type: 'contact', org: '海外平台运营方', person: 'Amy', item: '国际传播专栏账号授权与结算',
    progress: '合同条款第二轮沟通，分成比例待确认', status: 'doing',
    nextFollow: '2026-12-02', projectId: 'P4', ownerId: 'U6', deptId: 'D2', centerId: 'CT1',
    note: '需办公室复核合同模板后再签', createdBy: 'U6',
    at: '2026-11-18T06:00:00.000Z', updatedAt: '2026-11-22T09:30:00.000Z',
  },
];
const MEETINGS = [
  {
    id: 'MT1', type: 'meeting', title: '秋季迎新晚会第三次筹备会', date: '2026-11-22', place: '大学生活动中心 302',
    attendees: ['U9', 'U10', 'U4', 'U7', 'U11'],
    conclusion: '1. 场地与物料由陈慧萍对接校团委，11-27 前完成签字；2. 现场机位由视听部出三机位方案，12-05 前交审；3. 宣发部 12-08 启动预热，统一话题标签。',
    projectId: 'P3', ownerId: 'U9', deptId: 'D3', centerId: 'CT2', at: '2026-11-22T10:00:00.000Z', createdBy: 'U10',
  },
  {
    id: 'MT2', type: 'meeting', title: '东垸薪筑项目周会', date: '2026-11-24', place: '线上（飞书会议）',
    attendees: ['U12', 'U15', 'U14', 'U13'],
    conclusion: '申报材料 11-26 定稿；中期汇报视频初剪 12-03 交；拍摄许可由张子轩跟进文旅局回执。',
    projectId: 'P1', ownerId: 'U12', deptId: 'D6', centerId: 'CT3', at: '2026-11-24T02:00:00.000Z', createdBy: 'U12',
  },
];
const FORMS = [
  {
    id: 'FM1', title: '迎新晚会志愿者报名', desc: '面向全社招募晚会现场志愿者，统筹组统一排班。', scope: 'all', deptId: null, centerId: null,
    deadline: '2026-11-30', status: 'open', creatorId: 'U10', at: '2026-11-20T01:00:00.000Z',
    fields: [
      { key: 'f1', label: '姓名', type: 'text', required: true, options: [] },
      { key: 'f2', label: '所在部门', type: 'text', required: true, options: [] },
      { key: 'f3', label: '可到岗时间', type: 'date', required: true, options: [] },
      { key: 'f4', label: '联系方式', type: 'text', required: false, options: [] },
      { key: 'f5', label: '岗位意向', type: 'select', required: false, options: ['场务', '摄影', '引导', '后台'] },
    ],
    responses: [
      { userId: 'U7', deptId: 'D1', at: '2026-11-21T02:00:00.000Z', answers: { f1: '张婉怡', f2: '视听部', f3: '2026-12-14', f4: '138****6621', f5: '摄影' } },
      { userId: 'U8', deptId: 'D2', at: '2026-11-21T06:30:00.000Z', answers: { f1: '夏晓稀', f2: '宣发部', f3: '2026-12-15', f4: '139****3302', f5: '引导' } },
      { userId: 'U11', deptId: 'D4', at: '2026-11-23T03:00:00.000Z', answers: { f1: '吴芮绮', f2: '策划部', f3: '2026-12-14', f4: '137****9188', f5: '后台' } },
    ],
  },
  {
    id: 'FM2', title: '校运会素材征集', desc: '征集校运会期间的图片与短视频原片，用于融媒体报道。', scope: 'center', deptId: null, centerId: 'CT1',
    deadline: '2026-12-01', status: 'open', creatorId: 'U5', at: '2026-11-18T02:00:00.000Z',
    fields: [
      { key: 'f1', label: '作品名称', type: 'text', required: true, options: [] },
      { key: 'f2', label: '素材链接', type: 'text', required: true, options: [] },
      { key: 'f3', label: '拍摄说明', type: 'textarea', required: false, options: [] },
    ],
    responses: [],
  },
  {
    id: 'FM3', title: '国际传播专栏选题调研', desc: '收集大家对外传播选题想法，作为 12 月专栏排期依据。', scope: 'dept', deptId: 'D2', centerId: 'CT1',
    deadline: '2026-11-29', status: 'open', creatorId: 'U6', at: '2026-11-19T05:00:00.000Z',
    fields: [
      { key: 'f1', label: '选题方向', type: 'text', required: true, options: [] },
      { key: 'f2', label: '预计制作周期（天）', type: 'number', required: false, options: [] },
      { key: 'f3', label: '需要的支持', type: 'textarea', required: false, options: [] },
    ],
    responses: [],
  },
];

function seed() {
  return {
    settings: {
      systemName: '黄冈师范学院传媒与影视学院话艺社 · 协同办公系统',
      shortName: '话艺社',
      version: 'v3.1（2026 年 11 月制）',
      orgName: '话艺社',
      fullName: '黄冈师范学院传媒与影视学院话艺社',
      slogan: '通言悟语，话艺明智',
      allowUserUpload: true,
      advanceDays: 1,
      noticePublic: true,
      guideUpdatedAt: nowIso(),
      permGrants: {
        publishNotice: ['U2', 'U3', 'U4', 'U5', 'U6', 'U9', 'U10', 'U12'],
        approveFinance: ['U2', 'U3', 'U5', 'U9', 'U12'],
        manageOrg: ['U2', 'U3'],
        manageFiles: ['U2', 'U3', 'U4'],
        viewLogs: ['U2', 'U3'],
        managePermissions: ['U2'],
        createProject: ['U2', 'U3', 'U4', 'U5', 'U6', 'U9', 'U10', 'U12'],
        createForm: ['U2', 'U3', 'U4', 'U5', 'U6', 'U9', 'U10', 'U12'],
        exportTasks: ['U2', 'U3', 'U4', 'U5', 'U6', 'U9', 'U10', 'U12'],
        uploadFile: ['U2', 'U3', 'U4', 'U5', 'U6', 'U9', 'U10', 'U12', 'U14'],
      },
      lastWeeklyPush: '',
      lastMonthlyPush: '',
    },
    committee: COMMITTEE,
    weeklyReport: {
      title: '话艺社 2026 年第 48 周工作周报',
      period: '2026-11-23 至 2026-11-29',
      generatedAt: '2026-11-23T00:00:00.000Z',
      intro: '本周全社在办任务 16 项，其中一级响应 2 项；融合媒体中心完成校运会三机位拍摄与矩阵发布，策划演艺中心推进迎新晚会物料与流程，科研创新中心完成四组遴选答辩并转入申报材料定稿。',
      centers: [
        { id: 'CT1', name: '融合媒体中心', done: 2, total: 6, pct: 33, note: '校运会开幕式拍摄完成，赛事集锦进入审片；东垸薪筑中期视频初剪进行中。' },
        { id: 'CT2', name: '策划演艺中心', done: 0, total: 3, pct: 0, note: '迎新晚会场地已确认，物料清单待赞助方签字；节目单完成 30%。' },
        { id: 'CT3', name: '科研创新中心', done: 2, total: 5, pct: 40, note: '四组遴选答辩完成，申报材料定稿进入 60%；拍摄许可等待文旅局回执。' },
      ],
      risks: ['东垸薪筑申报材料 11-26 截止，当前进度 60%，存在延期风险。', '迎新晚会物料待签字确认，影响 12-10 进场报备。'],
      next: ['办公室完成 11 月绩效口径统一与月报汇总。', '各中心按周工作表推进，周四前提交本周进展。'],
    },
    centers: CENTERS, depts: DEPTS, groups: GROUPS,
    users: USERS,
    projects: PROJECTS.map((p) => ({ ...p, signups: p.signups || [], visibility: 'all' })),
    tasks: TASKS, deps: DEPS,
    weekly: WEEKLY,
    notices: NOTICES.map((n) => ({ ...n, section: n.section || 'general', scope: n.scope || 'all' })),
    files: FILES.map((f) => ({ ...f, archived: false, viewLevel: f.visibility === 'level1' ? 'level1' : 'all', downloadLevel: f.visibility === 'level1' ? 'level1' : 'all' })),
    approvals: APPROVALS,
    collectForms: [], logs: LOGS, aiPending: AI_PENDING, regReqs: REG_REQS.map((r) => ({ ...r, centerId: r.centerId || (DEPTS.find((d) => d.id === r.deptId) || {}).centerId || null })),
    contacts: CONTACTS, meetings: MEETINGS, forms: FORMS,
    notifications: [
      { id: 'M1', toId: 'U2', title: '待你审批：用款申请（迎新晚会物料预付）', body: '陈慧萍提交，金额 ¥5200，中心已通过，待主席、办公室及其余中心主任联签。', kind: 'approval', refId: 'A3', at: '2026-11-24T01:30:00.000Z', read: false },
      { id: 'M2', toId: 'U2', title: '任务即将到期：东垸薪筑申报材料定稿', body: '11-26 截止，当前进度 60%，负责人张子轩、付承琳。', kind: 'task', refId: 'T1', at: '2026-11-24T23:30:00.000Z', read: false },
      { id: 'M3', toId: 'U7', title: '任务即将到期：赛事集锦剪辑与审片', body: '11-27 截止，请及时更新进度。', kind: 'task', refId: 'T7', at: '2026-11-24T23:30:00.000Z', read: false },
      { id: 'M4', toId: 'U12', title: '一级响应任务已发布', body: '「东垸薪筑申报材料定稿」需 11-26 前完成，办公室已同步督办。', kind: 'task', refId: 'T1', at: '2026-11-24T02:00:00.000Z', read: false },
      { id: 'M5', toId: 'U3', title: '本周工作周报已生成', body: '话艺社第 48 周周报已生成，可在工作台查看完整版。', kind: 'weekly', refId: 'weekly', at: '2026-11-23T00:00:00.000Z', read: false },
    ],
    meta: { createdAt: '2026-10-08T02:00:00.000Z', version: 3, initPassword: INIT_PW },
  };
}

let db = null;
let pool = null;
let saveTimer = null;
let flushRunning = false;
let dirty = false;
let initPromise = null;

function normalize(doc) {
  const s = seed();
  for (const k of Object.keys(s)) if (doc[k] == null) doc[k] = s[k];
  doc.meta = doc.meta || {};
  if (doc.settings && String(doc.settings.version || '').startsWith('v3.0')) doc.settings.version = s.settings.version;
  return doc;
}
function ensureDb() {
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify(seed(), null, 2), 'utf8');
}
function readLocal() {
  try {
    if (!fs.existsSync(DB_FILE)) return null;
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch { return null; }
}
function loadLocal() {
  ensureDb();
  db = normalize(readLocal() || seed());
  return db;
}
function get() {
  if (!db) db = normalize(readLocal() || seed());
  return db;
}
function replace(doc) {
  db = normalize(doc);
  save();
  return db;
}

async function init() {
  if (db) return db;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (!DATABASE_URL) { console.log('[store] 使用本地 JSON 存储：' + DB_FILE); return loadLocal(); }
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: DATABASE_URL,
      max: 4,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
      ssl: needsSsl() ? { rejectUnauthorized: false } : undefined,
    });
    await pool.query(`CREATE TABLE IF NOT EXISTS oa_state (
      id text PRIMARY KEY,
      doc jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    const r = await pool.query('SELECT doc FROM oa_state WHERE id = $1', [STATE_ID]);
    if (r.rows[0]) {
      db = normalize(r.rows[0].doc);
      console.log('[store] 已从 PostgreSQL 加载状态：' + STATE_ID);
    } else {
      db = normalize(readLocal() || seed());
      await persistSnapshot(JSON.stringify(db));
      console.log('[store] PostgreSQL 无状态，已写入初始数据：' + STATE_ID);
    }
    return db;
  })().catch(async (e) => {
    console.error('[store] PostgreSQL 初始化失败：' + e.message);
    try { if (pool) await pool.end(); } catch {}
    pool = null;
    if (STORE_STRICT) throw new Error('远程数据库不可用，已拒绝以临时存储启动：' + e.message);
    return loadLocal();
  });
  return initPromise;
}

function writeLocal(snapshot) {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, snapshot, 'utf8');
  fs.renameSync(tmp, DB_FILE);
}
async function persistSnapshot(snapshot) {
  try { writeLocal(snapshot); } catch (e) { console.error('[store] 本地备份失败：' + e.message); }
  if (!pool) return;
  await pool.query(
    `INSERT INTO oa_state (id, doc, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (id) DO UPDATE SET doc = EXCLUDED.doc, updated_at = now()`,
    [STATE_ID, snapshot]
  );
}
function save() {
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush();
  }, 300);
}
async function flush() {
  if (flushRunning) { dirty = true; return; }
  if (!dirty || !db) return;
  dirty = false;
  flushRunning = true;
  const snapshot = JSON.stringify(db, null, 2);
  try {
    await persistSnapshot(snapshot);
  } catch (e) {
    console.error('[store] 保存失败：' + e.message);
    dirty = true;
    if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 3000);
  } finally {
    flushRunning = false;
  }
}
async function flushNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  dirty = true;
  while (flushRunning) await new Promise((r) => setTimeout(r, 50));
  await flush();
}
async function close() {
  await flushNow();
  if (pool) { await pool.end(); pool = null; }
}
function nextId(prefix, letter) {
  const list = db[prefix] || [];
  let n = 0;
  for (const x of list) {
    const m = String(x.id || '').match(new RegExp(`^${letter}(\\d+)$`));
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `${letter}${n + 1}`;
}

module.exports = { get, replace, save, init, flushNow, close, seed, todayStr, nowIso, hashPassword, verifyPassword, secret, nextId, INIT_PW, DB_FILE, DATA_DIR, DATABASE_URL, CENTERS, DEPTS, GROUPS };

