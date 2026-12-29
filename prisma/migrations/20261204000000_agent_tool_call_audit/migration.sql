-- ============================================================
-- 工具调用审计表补齐
--
-- 背景：AgentToolCall 在 init 迁移里就建好了，但
--   ① runId 是 NOT NULL —— 聊天里的 Tool Loop 没有 AgentRun，写法被卡死
--   ② 没有 conversationId / stepNumber —— 无法定位"第几轮对话的第几步"
--   ③ 全项目从没往这张表写过一行，idempotencyKey 的唯一约束形同虚设
--
-- 这次把这张表真正接线起来（见 src/lib/agent/audit.ts）：
-- 聊天场景用 conversationId 归属，runId 留空。
-- ============================================================

-- 1. runId 改为可空（聊天场景没有 AgentRun）
ALTER TABLE "agenttoolcall" ALTER COLUMN "runId" DROP NOT NULL;

-- 2. 新增归属与定位字段
ALTER TABLE "agenttoolcall" ADD COLUMN "conversationId" TEXT;
ALTER TABLE "agenttoolcall" ADD COLUMN "stepNumber" INTEGER;

-- 3. 查询索引：按会话回溯一次对话里所有工具调用、按工具名做统计
CREATE INDEX "agenttoolcall_conversationId_createdAt_idx" ON "agenttoolcall"("conversationId", "createdAt");
CREATE INDEX "agenttoolcall_toolName_createdAt_idx" ON "agenttoolcall"("toolName", "createdAt");
