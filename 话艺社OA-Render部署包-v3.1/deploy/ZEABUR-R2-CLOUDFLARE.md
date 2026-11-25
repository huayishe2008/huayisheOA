# Zeabur + Cloudflare R2 + Cloudflare 部署手册

适用于当前 `话艺社 OA v3.1`：Node 22 服务保持不变，状态落 PostgreSQL，文件落 R2，Cloudflare 负责域名/CDN/HTTPS，Zeabur 负责运行容器。

## 先说明两个免费版的真实限制

- **Zeabur Free**：服务空闲会自动休眠，下一次访问冷启动几秒；没有 SLA。适合社团日常使用，但不能承诺“7×24 绝对不休眠”。
- **R2 Free**：每月 10 GB 存储、100 万次 A 类请求、1000 万次 B 类请求，公网流出免费。正常社团素材够用，超过 10 GB 会计费。
- 如果要严格保证“任何时刻都秒开”，把 Zeabur 升到 Dev（US$5/月）；代码不用改。
- 免费版周报/月复盘提醒可能因为休眠而延后；用下面的 Cloudflare Cron Worker 在周一/月初主动唤醒即可解决。

## 0. 生成两个密钥

在 PowerShell 执行，把输出分别记为 `OA_SECRET` 和 `CRON_SECRET`：

```powershell
-join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
```

## 1. Cloudflare R2

1. 登录 Cloudflare → R2 → **Create bucket**，名称如 `huayishe-oa`。
2. 进入 R2 → **Manage R2 API Tokens** → **Create API token**。
3. 权限选 **Object Read & Write**，最好只授权这个 bucket；创建后复制：
   - Access Key ID
   - Secret Access Key
   - Account ID（R2 概览页右上角）
4. 不需要开 Public Access；文件由 OA 服务端鉴权后代理下载。

## 2. Zeabur 创建 PostgreSQL 和 OA 服务

1. 新建 Project，添加 **PostgreSQL** 服务；复制它的 `POSTGRES_CONNECTION_STRING`。
2. 添加 **Service → Git**，连接本项目仓库；Zeabur 会自动使用根目录 `Dockerfile` 构建。
3. 在 OA 服务的 **Variables** 中添加：

```text
DATABASE_URL=<PostgreSQL 的 POSTGRES_CONNECTION_STRING>
OA_STORE_STRICT=1
OA_SECRET=<第 0 步生成>
CRON_SECRET=<第 0 步生成>
IMPORT_SECRET=<第 0 步生成>
TZ=Asia/Shanghai
R2_ACCOUNT_ID=<Cloudflare Account ID>
R2_ACCESS_KEY_ID=<R2 Access Key ID>
R2_SECRET_ACCESS_KEY=<R2 Secret Access Key>
R2_BUCKET=huayishe-oa
```

如果 Zeabur 支持变量引用，`DATABASE_URL` 可写为 `${POSTGRES_CONNECTION_STRING}`；直接粘贴连接串也可以。
4. 部署完成后打开 `https://<服务域名>/api/health`，应看到：

```json
{ "ok": true, "data": { "store": "postgres", "r2": { "enabled": true } } }
```

如果 `store` 仍是 `json` 或 `r2.enabled` 是 `false`，先检查 Variables 是否保存并重新部署。

> 保持 OA 服务 **单副本（1 replica）**。当前用整份 JSONB 快照保存状态，适合 50 人规模；多副本同时写会互相覆盖。

## 3. 导入本地 V3 数据（首次部署做一次）

推荐用 `push-cloud.js`：它把本地文件先传到 R2，再把整份快照 POST 给线上 OA，不要求本机直连 Zeabur 内网数据库。先在本地安装依赖：

```powershell
cd C:\Users\LumosY\Doubao\chats\2026-11-24\new-chat\chuanmei-oa
npm install
$env:OA_BASE_URL="https://<Zeabur 默认服务域名>"
$env:IMPORT_SECRET="<与 Zeabur 上的 IMPORT_SECRET 相同>"
$env:R2_ACCOUNT_ID="..."
$env:R2_ACCESS_KEY_ID="..."
$env:R2_SECRET_ACCESS_KEY="..."
$env:R2_BUCKET="huayishe-oa"
node scripts/push-cloud.js
```

成功时返回类似 `云端返回 200：{"ok":true,...}`。导入完成后建议在 Zeabur 删除 `IMPORT_SECRET` 并重新部署，关闭一次性导入入口。

高级用法：如果 Zeabur 给你开了公网 TCP 代理，也可以用 `node scripts/seed-cloud.js` 直接写 PostgreSQL；`--skip-files` 只迁数据，`--dry-run` 只检查。

> 生产库已有真实数据后不要重复执行，否则会用本地快照覆盖线上状态。需要恢复时先备份线上 `oa_state`。

## 4. Cloudflare 域名

1. 在 Zeabur 服务 → Networking → 添加自定义域名 `oa.你的域名`，Zeabur 会给出 CNAME 目标。
2. 在 Cloudflare DNS 添加 CNAME：`oa` → Zeabur 给出的目标，开启代理（橙色云）。
3. SSL/TLS 模式选 **Full (strict)**；Zeabur 已提供有效证书。
4. 手机切 4G/5G 打开 `https://oa.你的域名`，确认不是只在内网可用。

## 5. 周报/月复盘定时唤醒（免费版建议做）

Free 休眠时进程内定时器不会跑。用 `deploy/cloudflare-cron/` 里的小 Worker：

1. Cloudflare → Workers & Pages → Create Worker，粘贴 `worker.js`。
2. 在 Worker 的 Settings → Variables 添加：
   - `OA_BASE_URL=https://<Zeabur 默认服务域名>`（用 Zeabur 的 `*.zeabur.app` 地址，避免和自定义域名代理互相绕）
   - `CRON_SECRET=<与 Zeabur 相同的值>`
3. 在 Triggers → Cron Triggers 添加：
   - `0 0 * * 1`（每周一 00:00 UTC = 北京 08:00）
   - `0 0 1 * *`（每月 1 日 00:00 UTC = 北京 08:00）
4. 手动测试（需带密钥；直接浏览器打开会 403）：

```bash
curl -H "x-admin-key: <CRON_SECRET>" https://<worker>.workers.dev
```

返回 `{"ok":true,...}` 即 Worker 能唤醒 OA 的 `/api/internal/cron`。

没有 Worker 也不会丢数据；只是休眠期间不会主动推送，等下一次有人访问时补跑。

## 6. 上线检查

- [ ] `/api/health` 显示 `store: postgres`、`r2.enabled: true`
- [ ] 登录、任务、通知、审批正常
- [ ] 上传一个 10 MB 文件，资料库能看到；下载内容一致
- [ ] 删除文件后 R2 对象也删除（Cloudflare R2 控制台确认）
- [ ] 手机 4G 可访问，HTTPS 正常
- [ ] 修改初始密码，访客账号按需停用
- [ ] 记录 `OA_SECRET`：更换会导致所有人重新登录
- [ ] R2 存储量 < 10 GB；定期清理过期素材

## 7. 日常更新与备份

- 更新：Git push，Zeabur 自动重建；数据在 PostgreSQL/R2，不受容器重建影响。
- 备份：管理后台可下载 `db.json` 快照；R2 桶定期复制到另一个桶或本地。
- 回滚：Zeabur 选择上一个 Deployment。
- 查看日志：Zeabur 服务 Logs；免费版只保留 48 小时。
