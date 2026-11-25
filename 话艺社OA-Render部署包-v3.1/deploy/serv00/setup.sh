#!/bin/sh
# 话艺社 OA · Serv00 一键安装脚本
# 在项目根目录执行：sh deploy/serv00/setup.sh
# 需要先有：Serv00 账号、已添加的 Node.js 网站、PostgreSQL 数据库、Cloudflare R2 桶。
set -eu
umask 077

HOME_DIR="${HOME:-/usr/home/$(id -un)}"
SELF_DIR=$(dirname "$0")
SRC_DIR=$(cd "$SELF_DIR/../.." && pwd)
ENV_FILE="$HOME_DIR/.oa-env"
# 重跑安装时沿用旧密钥，避免把所有人的登录 token 作废
[ -f "$ENV_FILE" ] && . "$ENV_FILE"

say() { printf '\n%s\n' "$*"; }
ask() {
  # ask "提示" [默认值]；结果放在 ANSWER
  if [ -n "${2:-}" ]; then printf '%s [%s]: ' "$1" "$2"; else printf '%s: ' "$1"; fi
  IFS= read -r ANSWER
  [ -z "$ANSWER" ] && ANSWER="${2:-}"
}

rand_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
  fi
}

say '=== 话艺社 OA · Serv00 安装 ==='
say "项目源目录：$SRC_DIR"
[ -f "$SRC_DIR/server.js" ] || { say "找不到 $SRC_DIR/server.js，请在项目根目录执行本脚本"; exit 1; }

if [ -z "${OA_DOMAIN:-}" ]; then ask 'Serv00 网站域名（例如 oa.xxx.serv00.net）'; OA_DOMAIN=$ANSWER; fi
[ -n "${OA_DOMAIN:-}" ] || { say '域名不能为空'; exit 1; }
if [ -z "${DATABASE_URL:-}" ]; then ask 'PostgreSQL 连接串（postgresql://用户:密码@pgsqlX.serv00.com:5432/库名）'; DATABASE_URL=$ANSWER; fi
[ -n "${DATABASE_URL:-}" ] || { say 'DATABASE_URL 不能为空'; exit 1; }
if [ -z "${R2_ACCOUNT_ID:-}" ]; then ask 'Cloudflare Account ID'; R2_ACCOUNT_ID=$ANSWER; fi
if [ -z "${R2_ACCESS_KEY_ID:-}" ]; then ask 'R2 Access Key ID'; R2_ACCESS_KEY_ID=$ANSWER; fi
if [ -z "${R2_SECRET_ACCESS_KEY:-}" ]; then ask 'R2 Secret Access Key'; R2_SECRET_ACCESS_KEY=$ANSWER; fi
if [ -z "${R2_BUCKET:-}" ]; then ask 'R2 桶名' 'huayishe-oa'; R2_BUCKET=$ANSWER; fi
R2_BUCKET="${R2_BUCKET:-huayishe-oa}"

APP_DIR="${OA_APP_DIR:-$HOME_DIR/domains/$OA_DOMAIN/public_nodejs}"
say "应用目录：$APP_DIR"

# 1. 复制项目文件（不复制本地 data / node_modules）
mkdir -p "$APP_DIR"
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  for f in server.js store.js app.js package.json package-lock.json; do
    [ -f "$SRC_DIR/$f" ] && cp "$SRC_DIR/$f" "$APP_DIR/$f"
  done
  for d in public lib scripts; do
    if [ -d "$SRC_DIR/$d" ]; then
      if [ -d "$APP_DIR/$d" ]; then
        cp -R "$SRC_DIR/$d/." "$APP_DIR/$d/"
      else
        cp -R "$SRC_DIR/$d" "$APP_DIR/$d"
      fi
    fi
  done
fi
mkdir -p "$APP_DIR/data/files" "$APP_DIR/tmp"

# 2. 选择 Node/npm
NODE_BIN="${OA_NODE_BIN:-}"
if [ -z "$NODE_BIN" ]; then
  if command -v node22 >/dev/null 2>&1; then NODE_BIN=$(command -v node22); else NODE_BIN=$(command -v node); fi
fi
NPM_BIN="${OA_NPM_BIN:-}"
if [ -z "$NPM_BIN" ]; then
  if command -v npm22 >/dev/null 2>&1; then NPM_BIN=$(command -v npm22); else NPM_BIN=$(command -v npm); fi
fi
say "Node：$NODE_BIN"
say "npm ：$NPM_BIN"
"$NODE_BIN" -v

# 3. 安装依赖（纯 JS，无原生编译）
cd "$APP_DIR"
if [ -f package-lock.json ]; then
  "$NPM_BIN" ci --omit=dev
else
  "$NPM_BIN" install --omit=dev
fi

# 4. 写环境变量；Serv00 的 Passenger 会读取 ~/.bash_profile
OA_SECRET="${OA_SECRET:-$(rand_hex)}"
CRON_SECRET="${CRON_SECRET:-$(rand_hex)}"
IMPORT_SECRET="${IMPORT_SECRET:-$(rand_hex)}"
shquote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }
{
  printf '%s\n' '# 话艺社 OA · Serv00 环境变量（由 setup.sh 生成，勿提交到仓库）'
  printf 'export TZ=%s\n' "$(shquote 'Asia/Shanghai')"
  printf 'export NODE_ENV=%s\n' "$(shquote 'production')"
  printf 'export OA_STORE_STRICT=%s\n' "$(shquote '1')"
  printf 'export OA_DOMAIN=%s\n' "$(shquote "$OA_DOMAIN")"
  printf 'export OA_BASE_URL=%s\n' "$(shquote "https://$OA_DOMAIN")"
  printf 'export OA_APP_DIR=%s\n' "$(shquote "$APP_DIR")"
  printf 'export DATABASE_URL=%s\n' "$(shquote "$DATABASE_URL")"
  printf 'export OA_SECRET=%s\n' "$(shquote "$OA_SECRET")"
  printf 'export CRON_SECRET=%s\n' "$(shquote "$CRON_SECRET")"
  printf 'export IMPORT_SECRET=%s\n' "$(shquote "$IMPORT_SECRET")"
  printf 'export R2_ACCOUNT_ID=%s\n' "$(shquote "$R2_ACCOUNT_ID")"
  printf 'export R2_ACCESS_KEY_ID=%s\n' "$(shquote "$R2_ACCESS_KEY_ID")"
  printf 'export R2_SECRET_ACCESS_KEY=%s\n' "$(shquote "$R2_SECRET_ACCESS_KEY")"
  printf 'export R2_BUCKET=%s\n' "$(shquote "$R2_BUCKET")"
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"
PROFILE="$HOME_DIR/.bash_profile"
touch "$PROFILE"
if ! grep -q 'dot-oa-env' "$PROFILE" 2>/dev/null; then
  printf '\n# dot-oa-env\n[ -f "$HOME/.oa-env" ] && . "$HOME/.oa-env"\n' >> "$PROFILE"
fi
. "$ENV_FILE"

# 5. 创建/确认 Serv00 Node 网站
if command -v devil >/dev/null 2>&1; then
  if ! devil www list 2>/dev/null | grep -q "$OA_DOMAIN"; then
    say '未检测到该网站，尝试用 devil 创建 Node.js 站点…'
    devil www add "$OA_DOMAIN" nodejs "$NODE_BIN" production || {
      say "自动创建失败。请到 Serv00 面板 WWW websites → Add new website，类型选 Node.js，域名填 $OA_DOMAIN，再重跑本脚本。"
      exit 1
    }
  fi
  devil www options "$OA_DOMAIN" processes 1 >/dev/null 2>&1 || true
  devil www restart "$OA_DOMAIN" >/dev/null 2>&1 || true
else
  say '未找到 devil 命令；请确认网站已在面板中添加为 Node.js 类型。'
fi

# 6. 复制保活脚本
if [ -f "$SRC_DIR/deploy/serv00/keepalive.sh" ]; then
  cp "$SRC_DIR/deploy/serv00/keepalive.sh" "$HOME_DIR/oa-keepalive.sh"
  chmod 755 "$HOME_DIR/oa-keepalive.sh"
fi

say '=== 安装完成 ==='
say "健康检查：https://$OA_DOMAIN/api/health"
say '期望返回：store = postgres，r2.enabled = true'
say '如果 SSL 还没签发，先把 Cloudflare DNS 设为 DNS only，等 Serv00 面板签发证书后再开代理。'
say '下一步：在 Serv00 面板 Cron Jobs 添加每 5 分钟任务：'
say "  */5 * * * * /bin/sh $HOME_DIR/oa-keepalive.sh"
say '或手动执行一次：sh ~/oa-keepalive.sh && tail -n 20 ~/oa-keepalive.log'
say '数据迁移：在本地项目目录用 scripts/push-cloud.js，POST 到本域名。导入成功后删除 IMPORT_SECRET 并重启网站。'
