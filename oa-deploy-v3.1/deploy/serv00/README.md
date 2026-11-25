# 话艺社 OA · Serv00 部署手册

适用：Serv00 免费账号（FreeBSD 用户空间），用官方 Node.js 网站（Phusion Passenger）托管 OA，PostgreSQL 存状态，Cloudflare R2 存文件，Cloudflare 做域名/CDN。业务代码不改。

> 重要：Serv00 的 Node 站点由 Passenger 托管，**不需要 PM2**。强行用 PM2 占端口还要额外做反向代理，反而多一层故障。这里用「Passenger + 每 5 分钟保活」达到常驻效果。Serv00 官方说明：Node 应用 24 小时无请求会被自动关闭，下次访问再启动；保活脚本就是解决这一点。

## 0. 先准备四样东西

1. **Serv00 账号**，能 SSH 登录。登录后确认默认 Node 版本：`node22 -v` 或 `node -v`。
2. **一个网站域名**：可以先用 Serv00 分配的域名；自定义域名需要在 Serv00 面板 `WWW websites` 添加，类型选 **Node.js**，Node 二进制选 `node22`，环境选 `production`。站点目录会是：
   `/usr/home/<你的登录名>/domains/<域名>/public_nodejs`
3. **PostgreSQL 数据库**：Serv00 面板 `PostgreSQL → Add database` 建库；用户名和库名相同。主机按你的服务器编号：
   - SSH 是 `s5.serv00.com` → PostgreSQL 是 `pgsql5.serv00.com`
   - 端口 `5432`
   - 连接串：`postgresql://库名:密码@pgsqlX.serv00.com:5432/库名`
   - 密码里如果有 `@`、`/`、`#` 等符号，先做 URL 编码，或换一个只含字母数字的密码。
4. **Cloudflare R2**：建桶 `huayishe-oa`，创建 Object Read & Write 的 R2 API Token，记下 Account ID、Access Key ID、Secret Access Key。不要开 Public Access，文件由 OA 服务端鉴权代理。

## 1. 上传代码

把 `话艺社OA-部署包-v3.1.zip` 解压，把**里面的全部文件**（含 `app.js`、`server.js`、`public/`、`lib/`、`deploy/`）上传到：

```text
/usr/home/<登录名>/domains/<域名>/public_nodejs/
```

可以用 Serv00 文件管理器上传 zip 后解压，也可以在 Windows PowerShell 用 scp（先解压）：

```powershell
scp -r "C:\path\to\话艺社OA-部署包-v3.1\*" 用户名@sX.serv00.com:domains/你的域名/public_nodejs/
```

上传后 SSH 登录，确认：

```sh
cd ~/domains/你的域名/public_nodejs
ls server.js app.js package.json deploy/serv00/setup.sh
```

## 2. 一键安装

```sh
cd ~/domains/你的域名/public_nodejs
sh deploy/serv00/setup.sh
```

脚本会依次做：

- 复制代码到 `public_nodejs`（如果已经在目标目录就直接用当前目录）
- 用 `node22` / `npm22` 执行 `npm ci --omit=dev`
- 生成 `OA_SECRET`、`CRON_SECRET`、`IMPORT_SECRET`
- 把 `DATABASE_URL`、R2 密钥等写入 `~/.oa-env`（权限 600），并在 `~/.bash_profile` 里 source 它
- 如果网站还没创建，尝试 `devil www add <域名> nodejs <node22路径> production`
- 把保活脚本复制到 `~/oa-keepalive.sh`
- 重启 Passenger 站点

安装过程中会提示输入域名、PostgreSQL 连接串、R2 四个值。`OA_SECRET` 等三项自动生成，不需要你手填。

## 3. 验证服务

```sh
curl -sS https://你的域名/api/health
```

期望：

```json
{"ok":true,"data":{"store":"postgres","r2":{"enabled":true}}}
```

- `store` 还是 `json`：`DATABASE_URL` 没被 Passenger 读到。检查 `~/.oa-env` 和 `~/.bash_profile`，然后 `devil www restart 你的域名`。
- `r2.enabled=false`：R2 四个变量缺一个，或 `R2_ACCOUNT_ID` 没填。
- 502/503：看 `~/domains/你的域名/logs/error.log`，通常是 Node 依赖没装完或启动文件不是 `app.js`。

`app.js` 只是 `require('./server.js')`，给 Passenger 做入口；本地仍然用 `node server.js` 启动。

## 4. Cloudflare 域名和 HTTPS

1. 先在 Serv00 面板给域名签发 SSL（`SSL` 标签，按面板提示操作）。**证书没签发前，Cloudflare DNS 先设为 DNS only（灰云）**，否则 HTTP 验证可能被代理挡住。
2. 证书生效后，在 Cloudflare DNS 加记录：
   - 类型 CNAME，名称 `oa`，目标填 Serv00 面板给你的主机名（通常是 `sX.serv00.com`）
   - 或按 Serv00 面板要求加 A 记录到服务器 IP
3. 确认 `https://你的域名/api/health` 能通，再把 Cloudflare 小黄云打开，SSL 模式选 **Full** 或 **Full (strict)**（Serv00 证书有效时用 strict）。
4. 如果暂时没有自定义域名，直接用 Serv00 分配的域名，跳过这一步。

## 5. 导入本地 V3 数据

在本地项目目录执行（不要在这台 Serv00 上执行，数据源在你电脑）：

```powershell
cd C:\Users\LumosY\Doubao\chats\2026-11-24\new-chat\chuanmei-oa

$env:OA_BASE_URL="https://你的域名"
$env:IMPORT_SECRET="<Serv00 上 ~/.oa-env 里的 IMPORT_SECRET>"
$env:R2_ACCOUNT_ID="..."
$env:R2_ACCESS_KEY_ID="..."
$env:R2_SECRET_ACCESS_KEY="..."
$env:R2_BUCKET="huayishe-oa"

.\runtime\node.exe scripts\push-cloud.js
```

它会先把本地 `data/files/` 传到 R2，再把整份快照 POST 到线上 `/api/internal/import`。成功返回 `云端返回 200`。

导入成功后，SSH 到 Serv00：

```sh
# 删除一次性导入密钥，防止别人覆盖数据
sed -i '' '/IMPORT_SECRET/d' ~/.oa-env
devil www restart 你的域名
```

FreeBSD 的 `sed -i ''` 需要空参数；如果不熟，直接 `nano ~/.oa-env` 删掉 `export IMPORT_SECRET=...` 一行。

> 生产库已有真实数据后不要重复执行导入，否则会用本地快照覆盖线上。需要恢复先备份。

## 6. 保活脚本（重点）

`~/oa-keepalive.sh` 已由安装脚本放好。手动跑一次：

```sh
sh ~/oa-keepalive.sh
tail -n 20 ~/oa-keepalive.log
```

正常日志是 `health=200，进程正常`。

在 Serv00 面板 `Cron Jobs` 添加任务：

```text
执行频率：每 5 分钟（*/5 * * * *）
命令：/bin/sh /usr/home/<登录名>/oa-keepalive.sh
```

脚本行为：

- 每 5 分钟 GET `/api/health`，让 Passenger 不会因 24 小时无请求休眠
- 非 200 时，先 `touch public_nodejs/tmp/restart.txt`，再 `devil www restart 域名`
- 10 分钟内最多自动重启一次，避免死循环
- 日志超过 1MB 自动截断
- 有互斥锁，避免两个 cron 同时跑

这不是“永久在线 SLA”，但能解决 Serv00 的 24 小时空闲关闭和偶发进程退出。若社团要招新、报名高峰期完全不能停，建议后续换低价 VPS（RackNerd 等）或付费实例。

> **另一个必须记住的风险：Serv00 账号 90 天未通过 DevilWEB 面板或 SSH 登录，会被删除且数据不可恢复。** 保活脚本只发 HTTP 请求，不算账号登录。至少每 90 天手动登录一次面板/SSH；如果长期不开电脑，建议设手机日历提醒，或用一台常开的设备/GitHub Actions 每月 SSH 登录一次。

## 7. 常见问题

**Q：为什么不用 PM2？**
Serv00 的 Node 网站是 Passenger 托管，进程由平台拉起；PM2 是给有 root、能自己占端口的 VPS 用的。这里用 Passenger + 保活更稳。

**Q：上传大文件失败？**
OA 单文件上限由 `server.js` 的请求体限制决定；R2 只负责存储。先确认 `R2_*` 全部正确，再看 `~/domains/域名/logs/error.log`。Serv00 共享主机有内存/进程限制，建议单文件控制在 30MB 内。

**Q：定时任务（周一 8 点周报）还会跑吗？**
会。`server.js` 内部的定时器在 Node 进程活着时执行；保活让进程常驻。Free 共享主机不保证精确到秒，建议接受几分钟误差。

**Q：数据存哪？**
权威数据在 Serv00 的 PostgreSQL；本地 `data/db.json` 只是备份。文件在 R2；容器/主机重启不丢。

**Q：能多副本吗？**
不要。当前是整份 JSONB 快照写入，只适合单实例；50 人规模够用。

## 8. 相关文件

- `app.js`：Passenger 入口
- `deploy/serv00/setup.sh`：安装脚本
- `deploy/serv00/keepalive.sh`：保活/自愈脚本
- `scripts/push-cloud.js`：本地数据推到线上（不需要直连数据库）
- `.env.example`：环境变量模板
