'use strict';
/**
 * 把本地快照推到已经部署好的云端 OA（无需从本机直连云端 PostgreSQL）。
 *
 * 用法：
 *   $env:OA_BASE_URL="https://xxx.onrender.com"
 *   $env:IMPORT_SECRET="<与 Render 上的 IMPORT_SECRET 相同>"
 *   $env:R2_ACCOUNT_ID="..."; $env:R2_ACCESS_KEY_ID="..."; $env:R2_SECRET_ACCESS_KEY="..."; $env:R2_BUCKET="..."
 *   node scripts/push-cloud.js
 */
require('../lib/env');
const fs = require('node:fs');
const path = require('node:path');
const r2 = require('../lib/r2');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.OA_DATA_DIR ? path.resolve(process.env.OA_DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const FILES_DIR = path.join(DATA_DIR, 'files');
const BASE = String(process.env.OA_BASE_URL || '').replace(/\/$/, '');
const IMPORT_SECRET = process.env.IMPORT_SECRET || '';
const SKIP_FILES = process.argv.includes('--skip-files');

async function main() {
  if (!BASE) throw new Error('缺少 OA_BASE_URL');
  if (!IMPORT_SECRET) throw new Error('缺少 IMPORT_SECRET');
  if (!fs.existsSync(DB_FILE)) throw new Error('找不到本地数据库：' + DB_FILE);
  const doc = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const localFiles = (doc.files || []).filter((f) => fs.existsSync(path.join(FILES_DIR, `${f.id}.${f.ext || 'bin'}`)));

  if (localFiles.length && !SKIP_FILES && !r2.enabled()) {
    throw new Error(`有 ${localFiles.length} 个本地文件，但 R2 未配置；请补齐 R2_*，或加 --skip-files。`);
  }
  if (!SKIP_FILES && r2.enabled()) {
    let uploaded = 0;
    for (const f of doc.files || []) {
      const p = path.join(FILES_DIR, `${f.id}.${f.ext || 'bin'}`);
      if (!fs.existsSync(p)) continue;
      await r2.putFile(f, fs.readFileSync(p), f.mime || 'application/octet-stream');
      f.storage = 'r2';
      f.r2Key = r2.objectKey(f);
      f.r2Url = r2.publicUrl(f);
      uploaded += 1;
    }
    console.log(`已上传 ${uploaded} 个文件到 R2`);
  }

  const res = await fetch(`${BASE}/api/internal/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-import-key': IMPORT_SECRET },
    body: JSON.stringify(doc),
  });
  const text = await res.text();
  console.log(`云端返回 ${res.status}：${text.slice(0, 500)}`);
  if (!res.ok) throw new Error('导入失败');
}

main().catch((e) => { console.error('推送失败：' + e.message); process.exit(1); });
