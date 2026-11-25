'use strict';
/**
 * 极简 .env 读取器：只在进程环境变量不存在时补值。
 * 本地开发读项目根目录 .env；Render 等生产环境不提交 .env，直接使用平台环境变量。
 * 不依赖 dotenv，也不覆盖平台已经注入的变量。
 */
const fs = require('node:fs');
const path = require('node:path');

const ENV_FILE = process.env.OA_ENV_FILE
  ? path.resolve(process.env.OA_ENV_FILE)
  : path.join(__dirname, '..', '.env');

if (!process.env.OA_ENV_LOADED) {
  process.env.OA_ENV_LOADED = '1';
  try {
    if (fs.existsSync(ENV_FILE)) {
      const lines = fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (!m) continue;
        let value = m[2].trim();
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        if (process.env[m[1]] === undefined) process.env[m[1]] = value;
      }
    }
  } catch (e) {
    console.warn('[env] 读取 .env 失败：' + e.message);
  }
}
