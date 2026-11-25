#!/bin/sh
# 话艺社 OA · Serv00 保活 / 自愈脚本
# 作用：
#   1. 每 5 分钟请求一次 /api/health，避免 Passenger 因 24 小时无请求休眠；
#   2. 健康检查失败时，先 touch tmp/restart.txt，再调用 devil www restart；
#   3. 10 分钟内最多自动重启一次，避免故障时反复重启；
#   4. 日志超过 1MB 自动截断，防止占满 Serv00 空间。
# 安装位置：~/oa-keepalive.sh；Serv00 面板 Cron Jobs 每 5 分钟执行。
set -u

HOME_DIR="${HOME:-/usr/home/$(id -un)}"
[ -f "$HOME_DIR/.oa-env" ] && . "$HOME_DIR/.oa-env"

OA_DOMAIN="${OA_DOMAIN:-}"
OA_BASE_URL="${OA_BASE_URL:-}"
APP_DIR="${OA_APP_DIR:-$HOME_DIR/domains/$OA_DOMAIN/public_nodejs}"
LOG="$HOME_DIR/oa-keepalive.log"
LOCK="$HOME_DIR/.oa-keepalive.lock"
LAST="$HOME_DIR/.oa-last-restart"

if [ -z "$OA_BASE_URL" ] || [ -z "$OA_DOMAIN" ]; then
  echo "$(date '+%Y-%m-%d %H:%M:%S') 缺少 OA_BASE_URL / OA_DOMAIN，请检查 ~/.oa-env" >> "$LOG"
  exit 1
fi

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

# 日志轮转
if [ -f "$LOG" ]; then
  size=$(wc -c < "$LOG" | tr -d ' ')
  if [ "$size" -gt 1048576 ]; then
    tail -n 500 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"
  fi
fi

# 互斥锁；若上次进程已死，自动清理陈旧锁
if ! mkdir "$LOCK" 2>/dev/null; then
  oldpid=$(cat "$LOCK/pid" 2>/dev/null || true)
  if [ -n "$oldpid" ] && kill -0 "$oldpid" 2>/dev/null; then
    exit 0
  fi
  rm -rf "$LOCK"
  mkdir "$LOCK" 2>/dev/null || exit 0
fi
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' 0 1 2 15

check_health() {
  if command -v curl >/dev/null 2>&1; then
    curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "$OA_BASE_URL/api/health" 2>/dev/null
  else
    # FreeBSD 自带 fetch
    if fetch -q -T 20 -o /dev/null "$OA_BASE_URL/api/health" 2>/dev/null; then echo 200; else echo 000; fi
  fi
}

CODE=$(check_health)
if [ "$CODE" = "200" ]; then
  log "health=200，进程正常"
  exit 0
fi

log "health=$CODE，准备重启"

# 10 分钟冷却
now=$(date +%s)
last=0
[ -f "$LAST" ] && last=$(cat "$LAST" 2>/dev/null || echo 0)
if [ "$last" -gt 0 ] 2>/dev/null && [ $((now - last)) -lt 600 ]; then
  log "10 分钟内已重启过，跳过本次"
  exit 0
fi
date +%s > "$LAST"

mkdir -p "$APP_DIR/tmp" 2>/dev/null || true
touch "$APP_DIR/tmp/restart.txt" 2>/dev/null || true

if command -v devil >/dev/null 2>&1; then
  devil www restart "$OA_DOMAIN" >> "$LOG" 2>&1 || log "devil www restart 失败"
fi

sleep 8
CODE2=$(check_health)
if [ "$CODE2" = "200" ]; then
  log "重启后 health=200，已恢复"
else
  log "重启后 health=$CODE2，仍未恢复，请检查 ~/domains/$OA_DOMAIN/logs/error.log"
fi
