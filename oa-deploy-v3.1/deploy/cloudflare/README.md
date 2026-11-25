# 话艺社 OA · Cloudflare Tunnel 部署补充

本目录只做“把本地 V3 原样发布到公网”，**不修改 server.js / store.js / public 前端**。

## 为什么用 Tunnel，而不是 Pages / Workers

V3 是：

- Node 22 原生 HTTP 服务；
- 数据存本机 `data/db.json` 与 `data/files/`；
- 登录令牌、文件上传都依赖本地文件系统。

Cloudflare Pages 只能托管静态页面；Workers 没有可直接读写的本地 JSON 文件系统。要硬迁到 Workers，必须改造成 D1 / KV / R2，属于重写存储层，不符合“按本地 V3、不额外修改”的要求。

因此本方案采用 **Cloudflare Tunnel**：Cloudflare 提供公网域名与 HTTPS，流量通过加密隧道回到这台电脑的 `127.0.0.1:5273`。程序、数据、权限逻辑全部保持 V3 原样。

> 代价：这台电脑必须开机、联网、不休眠；关机或断网，公网地址即不可用。

## 目录内容

| 文件 | 用途 |
|---|---|
| `bin/cloudflared.exe` | 本机已放好的 Cloudflare 官方连接器（约 53 MB）；打包件不包含，首次运行 `install-cloudflared.ps1` 自动下载 |
| `install-cloudflared.ps1` | 缺连接器时从官方 GitHub 下载并校验可执行 |
| `start-oa.ps1` | 在后台启动 V3（端口 5273，日志写入项目根目录） |
| `tunnel-quick.ps1` | 临时 Quick Tunnel，不需要账号和域名，适合演示 |
| `cloudflare-service.ps1` | 用 Dashboard 生成的 Token 安装为 Windows 服务（长期方案） |
| `uninstall-cloudflare-service.ps1` | 卸载 cloudflared Windows 服务 |
| `install-oa-autostart.ps1` | 让 OA 随当前用户登录自动启动（可选） |
| `config.yml.example` | 本地命名隧道的手工配置模板，不含密钥 |
| `.gitignore` | 防止把凭据、Token、二进制提交出去 |

## 方案一：长期使用（推荐，Token + Windows 服务）

### 1. Cloudflare 后台建隧道

1. 登录 Cloudflare，进入 **Zero Trust → Networks → Tunnels**。
2. **Create a tunnel**，选择 **Cloudflared**，命名如 `huayishe-oa`。
3. 环境选 **Windows 64-bit**，复制页面给出的安装 Token（只显示一次）。
4. 在该隧道的 **Public Hostname** 添加：
   - Subdomain：`oa`（或你想要的二级名）
   - Domain：选择已托管在 Cloudflare 的域名
   - Service：`http://127.0.0.1:5273`
   - 其余保持默认，保存。

### 2. 本机启动 OA

```powershell
cd <项目根>\deploy\cloudflare
powershell -ExecutionPolicy Bypass -File .\start-oa.ps1
```

确认本机可打开 `http://localhost:5273`。

### 3. 安装 Cloudflare 服务（管理员 PowerShell）

```powershell
cd <项目根>\deploy\cloudflare
.\cloudflare-service.ps1 -Token "<后台复制的 Token>"
```

脚本会调用 `cloudflared service install`，把连接器注册为开机自启的 Windows 服务；不需要在路由器上开放 5273 端口。

### 4. 设置 OA 登录自启（可选，管理员 PowerShell）

```powershell
.\install-oa-autostart.ps1
```

这样重启电脑并登录后，OA 和隧道都会自动恢复。**必须关闭睡眠 / 休眠**，否则公网会中断。

### 5. 验证

- 手机用 4G/5G 打开 `https://oa.你的域名`，不要连本机 Wi-Fi；
- 登录页、登录、上传文件、导出各测一次；
- Cloudflare 后台 Tunnel 状态应为 **Healthy**。

## 方案二：临时演示（Quick Tunnel，不需要账号）

```powershell
cd ...\deploy\cloudflare
.\tunnel-quick.ps1
```

终端会输出一个 `https://xxxx.trycloudflare.com` 临时地址。它：

- 不需要 Cloudflare 账号与域名；
- 每次重启都会变；
- 只适合评审 / 短时演示，不要作为正式地址发给社团成员。

## 方案三：本地命名隧道（不用 Dashboard Token）

适合已经 `cloudflared tunnel login` 的机器：

```powershell
.\bin\cloudflared.exe tunnel login
.\bin\cloudflared.exe tunnel create huayishe-oa
.\bin\cloudflared.exe tunnel route dns huayishe-oa oa.你的域名
copy config.yml.example config.yml
notepad config.yml
.\bin\cloudflared.exe tunnel --config .\config.yml run
```

`config.yml` 需要把 `REPLACE_WITH_TUNNEL_UUID` 换成 `tunnel create` 输出的 UUID，把 `credentials-file` 指向 `%USERPROFILE%\.cloudflared\<UUID>.json`。`config.yml` 含凭据路径，已被 `.gitignore` 排除，不要打包外发。

## 上线检查清单

- [ ] `http://localhost:5273` 本机可登录
- [ ] 安装正式服务前，已关闭 Quick Tunnel 窗口（避免两条隧道同时在线）
- [ ] Cloudflare 隧道状态 Healthy
- [ ] 公网域名 HTTPS 可打开登录页
- [ ] 手机 4G/5G 实测可登录
- [ ] 修改一次任务、上传一个小文件，确认能落盘
- [ ] 关闭电脑睡眠；确认来电自动启动 / 登录自启
- [ ] 备份 `data/db.json`、`data/files/`、`data/secret.txt`
- [ ] 初始密码已全部改掉，访客账号按需停用

## 安全建议

- 公网暴露的是完整 OA 登录页，建议在 Cloudflare 侧开启 **WAF 速率限制**，防止登录爆破。
- 若只给社团内部使用，可在 Cloudflare Access 增加邮箱白名单策略；但会让每次登录多一步邮箱验证。
- 不要把 `data/`、`.cloudflared/`、`config.yml`、Token 放进任何公开仓库或部署包。
- Tunnel 只隐藏“入口”，不替代系统自身的三级权限与审批留痕；权限仍由 V3 服务端校验。
