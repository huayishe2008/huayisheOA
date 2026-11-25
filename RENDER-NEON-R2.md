# Render + Neon PostgreSQL + Cloudflare R2 上线手册

本项目是 **Node 22 原生 HTTP 服务**，不是 Express / Prisma。上线只做存储与配置适配，不改业务页面和权限逻辑。

## 这套方案是什么

| 层 | 选型 | 免费额度 / 注意 |
|---|---|---|
| 应用 | Render Web Service，Node Runtime | Free 计划；空闲约 15 分钟会休眠，首次访问有冷启动 |
| 数据库 | Neon PostgreSQL | Free 计划；状态整份存 `oa_state` 表；可能缩容到零，首次查询稍慢 |
| 文件 | Cloudflare R2，私有桶 | Free 10GB；文件只存 R2，数据库只存 key / 可选 URL |
| 域名 | Render 默认域名，或绑定自己的 Cloudflare 域名 | HTTPS 自动签发 |

**重要取舍：** “免费”和“7×24 秒开”不能同时保证。Render Free 会休眠，Neon Free 也会缩容。下面给的是“免费起步 + 尽量稳定”的方案；如果以后要求真正稳定，升级 Render Starter / Neon 付费即可，代码不用再改。

---

## 一、准备 GitHub 仓库

Render 只能从 Git 仓库拉代码；本机当前没有安装 `git` 命令，所以用下面任意一种方式即可，不需要写命令：

**方式 1：GitHub Desktop（推荐给非技术用户）**
1. 安装 GitHub Desktop，登录自己的 GitHub 账号。
2. `File → Add Local Repository`，选择项目文件夹 `chuanmei-oa`。
3. 如果提示不是 Git 仓库，点 `Create Repository`，仓库名填 `huayishe-oa`，本地路径保持当前文件夹。
4. 提交一次，点 `Publish repository`；不要勾选 “Keep this code private” 以外的错误选项（私有仓库也可以部署 Render）。
5. 之后每次改代码，Commit → Push 即可，Render 会自动重新部署。

**方式 2：GitHub 网页上传**
1. 在 GitHub 新建仓库 `huayishe-oa`。
2. 解压 `话艺社OA-Render部署包-v3.1.zip`。
3. 打开解压后的文件夹，把里面的**文件和文件夹**（不是最外层文件夹）拖到 GitHub 网页的 Add file → Upload files。
4. 确认 `render.yaml`、`package.json`、`server.js` 在仓库根目录，不要多套一层目录。

无论哪种方式，都**不要上传** `.env`、`data/`、`node_modules/`、日志、`runtime/`、`screenshots/`、`*.zip`。`.gitignore` 已经排除这些；网页上传时要手动避开。

Render 从 GitHub 拉代码，不需要把本机 `.env` 上传。

---

## 二、创建 Neon 数据库

1. 注册 Neon，创建 Free 项目，区域选离你近的（新加坡 / 东京等）。
2. 在 Connection Details 复制 **Pooled connection string**，形如：
   ```text
   postgresql://user:password@ep-xxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   ```
3. 连接串里必须带 `sslmode=require`；本项目的 `store.js` 也会自动识别 `neon.tech` 并开启 SSL。
4. 不需要手动建表。首次启动会自动执行：
   ```sql
   CREATE TABLE IF NOT EXISTS oa_state (
     id text PRIMARY KEY,
     doc jsonb NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   ```

**不要**把连接串写进代码或提交到 GitHub，只放 Render 环境变量。

---

## 三、创建 Cloudflare R2 桶

1. 进入 Cloudflare Dashboard → R2 → Create bucket，例如 `huayishe-oa`。
2. **Bucket 保持 Private**。这样文件下载仍然经过 OA 的权限校验，不会因为拿到直链就绕过权限。
3. 创建 R2 API Token：
   - 权限：Object Read & Write；
   - 资源：只选这个 bucket；
   - 记下 `Access Key ID`、`Secret Access Key`、Account ID。
4. 记录桶名 `R2_BUCKET=huayishe-oa`。
5. `R2_PUBLIC_BASE_URL` **可以不填**。只有当你给桶绑定了公开域名、确实需要公开直链时才填；它只作为记录字段，不会改变下载走鉴权代理的行为。

R2 的 S3 Endpoint 默认是：
```text
https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com
```
项目会自动拼出来，不需要额外填 `R2_ENDPOINT`。

---

## 四、在 Render 创建服务

### 方式 A：Blueprint（推荐，省手填）

1. Render Dashboard → New → Blueprint。
2. 选择你的 GitHub 仓库，Render 会读取根目录 `render.yaml`。
3. 按提示填写所有 `sync: false` 的变量（见下一节）。
4. 点击 Apply / Deploy。

### 方式 B：手动 Web Service

1. New → Web Service，连接仓库。
2. 配置：
   - Runtime：`Node`
   - Build Command：`npm install`
   - Start Command：`npm start`
   - Plan：`Free`
   - Health Check Path：`/api/health`
3. 在 Environment 面板逐项添加下面的变量。

---

## 五、Render 环境变量清单

在 Render 的 Environment / Blueprint 变量面板填写，**不要写进代码**：

| 变量 | 必填 | 示例 / 说明 |
|---|---|---|
| `NODE_ENV` | 是 | `production` |
| `NODE_VERSION` | 建议 | `22` |
| `OA_STORE_STRICT` | 是 | `1`；数据库不可用时拒绝以临时存储启动 |
| `DATABASE_URL` | 是 | Neon 连接串，带 `sslmode=require` |
| `PGSSLMODE` | 是 | `require` |
| `OA_SECRET` | 是 | 至少 32 字节随机字符串；可用 `openssl rand -hex 32` 生成 |
| `JWT_SECRET` | 可选 | 兼容旧变量名；与 `OA_SECRET` 二选一，`OA_SECRET` 优先 |
| `CRON_SECRET` | 是 | 定时任务接口密钥，独立随机 |
| `IMPORT_SECRET` | 是 | 首次导入快照用，独立随机 |
| `TZ` | 是 | `Asia/Shanghai` |
| `R2_ACCOUNT_ID` | 是 | Cloudflare Account ID |
| `R2_ACCESS_KEY_ID` | 是 | R2 API Token 的 Access Key |
| `R2_SECRET_ACCESS_KEY` | 是 | R2 API Token 的 Secret |
| `R2_BUCKET` | 是 | `huayishe-oa` |
| `R2_PUBLIC_BASE_URL` | 可选 | 私有桶留空；只有绑定公开域名才填 |

说明：

- **不要填 `PORT`**。Render 会自动注入 `PORT`，代码已经读取 `process.env.PORT` 并监听 `0.0.0.0`。
- 不需要 `R2_ENDPOINT`，除非你使用非 Cloudflare 的 S3 兼容服务。
- 如果只填 `JWT_SECRET` 不填 `OA_SECRET`，当前 HMAC 签名 token 会使用 `JWT_SECRET`；项目没有引入标准 JWT 库，避免改鉴权业务逻辑。

---

## 六、首次导入本地数据与文件

有两种方式，任选一种。

### 方式 1：推送到已部署的 Render（推荐）

在本地项目根目录，先填好本地 `.env` 的 R2 变量，然后执行：

```powershell
$env:OA_BASE_URL="https://<你的 Render 域名>"
$env:IMPORT_SECRET="<Render 上的 IMPORT_SECRET>"
node scripts/push-cloud.js
```

它会：

1. 把本地 `data/files` 的文件上传到 R2；
2. 给文件记录补 `r2Key`、`r2Url`（如果配置了公开前缀）；
3. 把整份快照 POST 到 Render 的 `/api/internal/import`；
4. 云端写入 Neon。

如果只想先导数据、文件以后再说：

```powershell
node scripts/push-cloud.js --skip-files
```

### 方式 2：本机直连 Neon 迁移

```powershell
node scripts/seed-cloud.js
```

需要本地 `.env` 同时有 `DATABASE_URL` 和 R2 变量；`--dry-run` 只检查不写入，`--skip-files` 只迁数据。

---

## 七、让免费服务尽量稳定

Render Free 的 Web Service 在一段时间无请求后会休眠，第一次打开需要等待唤醒。可以按需要加一层外部健康检查：

1. 用 UptimeRobot / cron-job.org 等免费监控，每 10 分钟请求一次：
   ```text
   https://<你的 Render 域名>/api/health
   ```
2. 这样大多数时间可以保持唤醒；Render Free 每月有实例小时额度，单个服务接近 24/7 时已经接近上限，不能承诺 SLA。
3. 如果某月额度用完，服务会暂停到下一个周期；对 OA 这种内部系统，建议至少保留“升级到 Starter”的预案。

周报/月报的进程内定时器只在服务醒着时运行。若要求准点，另建一个外部定时任务，定时请求：

```text
GET https://<你的 Render 域名>/api/internal/cron
Header: x-cron-key: <CRON_SECRET>
```

---

## 八、绑定 Cloudflare 域名（可选）

1. Render → Settings → Custom Domains，添加 `oa.你的域名`。
2. Cloudflare DNS 添加 CNAME 指向 Render 给的地址。
3. 初次配置建议先设为 **DNS only（灰云）**，等 Render 证书签发后再决定是否开代理；如果开橙云，SSL/TLS 选 Full (strict)，避免重定向循环。
4. OA 本身是动态页面，不建议给 HTML 做长缓存。

---

## 九、上线自检清单

### 启动与健康检查

- [ ] Render 日志出现 `PostgreSQL` 和 `Cloudflare R2`，不是 `本地 JSON` / `本地 data/files`。
- [ ] 打开 `/api/health`，返回：
  - `store: "postgres"`
  - `r2.enabled: true`
  - `r2.required: true`
- [ ] Render 的 Health Check 为绿色。

### 登录与权限

- [ ] 用 `libaiye / Oa@123456` 登录成功，首次登录强制改密。
- [ ] 普通成员账号可登录；访客只能查看，不能上传/下载/审批。
- [ ] 退出后重新登录，token 仍有效；修改密码后旧 token 失效符合预期。

### 文件

- [ ] 上传一个小文件（如 1KB txt），返回记录含 `storage: "r2"`、`r2Key`。
- [ ] 到 Cloudflare R2 控制台能看到 `files/F...` 对象。
- [ ] 用有权限账号走 `/api/files/:id/download` 下载成功；无权限账号返回 403。
- [ ] 重启 Render 服务后，刚上传的文件仍能下载（证明没有落临时磁盘）。
- [ ] 生产环境把 R2 变量临时删掉时，上传返回 503，而不是写本地磁盘。

### 数据库

- [ ] 新建/修改一条任务或通知，刷新页面后仍在。
- [ ] Render 重启后数据仍在（Neon 持久化）。
- [ ] Neon 的 `oa_state` 表有 `huayishe-oa-v3` 一行，`doc` 是 JSONB。
- [ ] 数据库断开时，`OA_STORE_STRICT=1` 会阻止服务以临时存储启动，避免数据分叉。

### 定时与导入

- [ ] `/api/internal/cron` 带正确 `x-cron-key` 返回 200；错误密钥返回 403。
- [ ] `/api/internal/import` 带正确 `x-import-key` 可导入；错误密钥返回 403。
- [ ] 首次导入后用户、任务、通知、文件数量与本地一致。

---

## 十、常见问题

**上传报 502 / R2 失败**
检查 R2 Access Key 是否只有当前桶权限、Bucket 名是否一致、系统时间是否准确。

**Render 启动失败，日志说数据库不可用**
确认 `DATABASE_URL` 带 `sslmode=require`，Neon 项目未暂停；`OA_STORE_STRICT=1` 时不会退回本地 JSON。

**文件记录有 `r2Key` 但没有 `r2Url`**
正常。私有桶不配置 `R2_PUBLIC_BASE_URL` 时 `r2Url` 为 null；下载走 `/api/files/:id/download` 鉴权代理。

**Render 打开很慢**
Free 计划冷启动；先加外部健康检查，或升级 Starter。不要把 Quick Tunnel / 本机常开当成正式方案。

**想把 R2 桶改公开**
不建议。公开直链会绕过 OA 的下载权限；如果确实需要，必须同时接受“拿到链接的人都能下载”的风险。
