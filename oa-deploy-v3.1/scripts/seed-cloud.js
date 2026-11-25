'use strict';
/**
 * 把本地 data/db.json 迁移到 Cloudflare R2 + Neon PostgreSQL。
 *
 * 用法（在项目根目录，先配置环境变量）：
 *   $env:DATABASE_URL="postgresql://..."
 *   $env:R2_ACCOUNT_ID="..."
 *   $env:R2_ACCESS_KEY_ID="..."
 *   $env:R2_SECRET_ACCESS_KEY="..."
 *   $env:R2_BUCKET="huayishe-oa"
 *   # 可选：$env:R2_PUBLIC_BASE_URL="https://pub-xxxx.r2.dev"
 *   node scripts/seed-cloud.js
 *
 * 没有文件、只想导入数据：node scripts/seed-cloud.js --skip-files
 * 只检查不写入：node scripts/seed-cloud.js --dry-run
 */
require('../lib/env');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const r2 = require('../lib/r2');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.OA_DATA_DIR ? path.resolve(process.env.OA_DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const FILES_DIR = path.join(DATA_DIR, 'files');
const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_CONNECTION_STRING || '';
const STATE_ID = process.env.OA_STATE_ID || 'huayishe-oa-v3';
const args = process.argv.slice(2);
const SKIP_FILES = args.includes('--skip-files');
const DRY_RUN = args.includes('--dry-run');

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

async function main() {
  if (!DATABASE_URL && !DRY_RUN) throw new Error('缺少 DATABASE_URL（或 POSTGRES_CONNECTION_STRING）');
  if (!fs.existsSync(DB_FILE)) throw new Error('找不到本地数据库：' + DB_FILE);
  const doc = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (!doc.files) doc.files = [];

  const localFiles = doc.files.filter((f) => {
    const p = path.join(FILES_DIR, `${f.id}.${f.ext || 'bin'}`);
    return fs.existsSync(p);
  });
  if (localFiles.length && !SKIP_FILES && !r2.enabled() && !DRY_RUN) {
    throw new Error(`检测到 ${localFiles.length} 个本地文件，但 R2 未配置。请补齐 R2_* 环境变量，或加 --skip-files 只迁数据。`);
  }
  if (localFiles.length && !SKIP_FILES && !r2.enabled() && DRY_RUN) {
    console.warn(`  ! dry-run：检测到 ${localFiles.length} 个本地文件，正式迁移前需要补齐 R2_*。`);
  }
  if (SKIP_FILES && localFiles.length) {
    console.warn(`  ! --skip-files：${localFiles.length} 个本地文件不会上传，线上这些文件将无法下载。`);
  }

  console.log(`本地状态：${doc.users.length} 用户 / ${doc.files.length} 文件记录`);
  console.log(`文件存储：${SKIP_FILES ? '跳过上传' : r2.enabled() ? 'Cloudflare R2' : '无文件'}`);
  if (DRY_RUN) return console.log('dry-run：未写入数据库。');

  if (!SKIP_FILES && r2.enabled()) {
    let uploaded = 0;
    for (const f of doc.files) {
      const p = path.join(FILES_DIR, `${f.id}.${f.ext || 'bin'}`);
      if (!fs.existsSync(p)) { console.warn(`  ! ${f.id} ${f.name} 本地实体缺失，跳过`); continue; }
      const buf = fs.readFileSync(p);
      await r2.putFile(f, buf, f.mime || 'application/octet-stream');
      f.storage = 'r2';
      f.r2Key = r2.objectKey(f);
      f.r2Url = r2.publicUrl(f);
      uploaded += 1;
    }
    console.log(`已上传 ${uploaded} 个文件到 R2`);
  }

  if (!doc.meta) doc.meta = {};
  if (process.env.OA_SECRET || process.env.JWT_SECRET) doc.meta.tokenSecret = process.env.OA_SECRET || process.env.JWT_SECRET;
  else if (!doc.meta.tokenSecret) {
    const secretFile = path.join(DATA_DIR, 'secret.txt');
    doc.meta.tokenSecret = fs.existsSync(secretFile)
      ? fs.readFileSync(secretFile, 'utf8').trim()
      : crypto.randomBytes(32).toString('hex');
  }

  const pool = new Pool({ connectionString: DATABASE_URL, max: 2, ssl: needsSsl() ? { rejectUnauthorized: false } : undefined });
  await pool.query(`CREATE TABLE IF NOT EXISTS oa_state (
    id text PRIMARY KEY,
    doc jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  await pool.query(
    `INSERT INTO oa_state (id, doc, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (id) DO UPDATE SET doc = EXCLUDED.doc, updated_at = now()`,
    [STATE_ID, JSON.stringify(doc)]
  );
  await pool.end();
  console.log(`已写入 PostgreSQL 状态：${STATE_ID}`);
}

main().catch((e) => { console.error('迁移失败：' + e.message); process.exit(1); });
