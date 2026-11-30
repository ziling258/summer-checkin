#!/bin/sh
# ============================================================
# 调度容器入口
#   无参数 → 写 crontab 并前台跑 crond
#   agent  → 手动触发一次每日 Agent（也可用来排查）
#   backup → 手动执行一次数据库备份
# ============================================================
set -eu

export TZ="${TZ:-Asia/Shanghai}"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

run_agent() {
  if [ -z "${CRON_SECRET:-}" ]; then
    log "跳过：CRON_SECRET 未配置（接口会直接 503）"
    return 0
  fi
  log "触发每日 Agent"
  # -m 180：cron 路由内部有 45s 预算 + 多用户串行，留足余量
  code=$(curl -sS -o /tmp/cron.out -w '%{http_code}' -m 180 \
    -H "Authorization: Bearer ${CRON_SECRET}" \
    "http://app:3000/api/agent/cron/daily" || echo "000")
  log "响应 HTTP ${code}：$(head -c 500 /tmp/cron.out 2>/dev/null || true)"
  [ "$code" = "200" ] || return 1
}

run_backup() {
  if [ -z "${DATABASE_URL:-}" ]; then
    log "跳过：DATABASE_URL 未配置"
    return 0
  fi
  mkdir -p /backup
  stamp=$(date '+%Y%m%d-%H%M%S')
  file="/backup/summer_checkin-${stamp}.dump"
  log "备份开始 → ${file}"
  # -Fc 自定义格式：体积小，可用 pg_restore 选择性恢复
  if pg_dump "$DATABASE_URL" --no-owner --no-privileges -Fc -f "$file"; then
    log "备份完成 $(du -h "$file" | cut -f1)"
  else
    log "备份失败"
    rm -f "$file"
    return 1
  fi
  # 只保留最近 7 份（每天一份 = 一周）
  ls -1t /backup/*.dump 2>/dev/null | tail -n +8 | while read -r old; do
    rm -f "$old"
    log "清理旧备份 $(basename "$old")"
  done
}

case "${1:-daemon}" in
  agent)  run_agent ;;
  backup) run_backup ;;
  daemon)
    # 缺配置时仍然启动，但每次都明确告知跳过原因 —— 比容器反复重启更好排查
    [ -n "${CRON_SECRET:-}" ] || log "⚠️  CRON_SECRET 未配置：每日 Agent 将被跳过"
    [ -n "${DATABASE_URL:-}" ] || log "⚠️  DATABASE_URL 未配置：数据库备份将被跳过"
    AGENT_CRON="${AGENT_CRON:-0 8 * * *}"    # 每天 08:00
    BACKUP_CRON="${BACKUP_CRON:-30 3 * * *}" # 每天 03:30
    cat > /etc/crontabs/root <<EOF
${AGENT_CRON} /scheduler.sh agent >> /proc/1/fd/1 2>&1
${BACKUP_CRON} /scheduler.sh backup >> /proc/1/fd/1 2>&1
EOF
    log "调度已启动（${TZ}）"
    log "  每日 Agent: ${AGENT_CRON}"
    log "  数据库备份: ${BACKUP_CRON}"
    exec crond -f -l 2
    ;;
  *)
    echo "用法: /scheduler.sh [daemon|agent|backup]" >&2
    exit 1
    ;;
esac
