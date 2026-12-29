#!/bin/sh
# 容器入口：
#   1) 先把数据库迁移跑到最新（否则新版本代码遇上老库会 SCHEMA_MISMATCH 直接崩）
#   2) 后台起 WebSocket sidecar
#   3) 前台起 Next.js 主进程（exec 让 node 成为 PID 1，能正确收到 SIGTERM）
# 依赖 depends_on + healthcheck 保证 Postgres 就绪
set -e

if [ -n "$DATABASE_URL" ]; then
  echo "[entrypoint] 执行数据库迁移..."
  if ! node node_modules/prisma/build/index.js migrate deploy; then
    echo "[entrypoint] 迁移失败，退出。请检查 DATABASE_URL 与 prisma/migrations 是否一致。" >&2
    exit 1
  fi
  echo "[entrypoint] 迁移完成。"
else
  echo "[entrypoint] 未设置 DATABASE_URL，跳过迁移。" >&2
fi

node node_modules/tsx/dist/cli.mjs server/index.ts &
exec node server.js
