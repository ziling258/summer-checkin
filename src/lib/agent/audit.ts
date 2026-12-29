// ============================================================
// 工具调用审计
//
// 为什么需要：
// 聊天里的 Tool Loop 让模型能直接改数据库（建计划、删待办、覆盖文档）。
// 如果每次调用都不留痕，出了事你没法回答「是哪个模型、在第几步、用什么参数干的」。
// AgentToolCall 这张表和它的 idempotencyKey 本来就在 schema 里，但一直是空的。
//
// 设计要点：
// ① 聊天场景没有 AgentRun，用 conversationId 归属（runId 留空）
// ② 写入是"尽力而为"：审计失败绝不能影响对话本身，所以整体 try/catch 且不 throw
// ③ 用 createMany + skipDuplicates，同一个 (conversationId, step, index) 重放不会重复插
// ============================================================

import { prisma } from "@/lib/prisma";

export interface ToolCallRecord {
  toolName: string;
  input: unknown;
  output?: unknown;
  error?: string;
  status: "success" | "error";
}

interface RecordOptions {
  conversationId?: string | null;
  runId?: string | null;
  stepId?: string | null;
  stepNumber: number;
  calls: ToolCallRecord[];
}

/** 把一次 LLM step 里的工具调用批量落库（尽力而为，失败不影响主流程）。 */
export async function recordToolCalls(options: RecordOptions): Promise<void> {
  const { conversationId, runId, stepId, stepNumber, calls } = options;
  if (calls.length === 0) return;
  // 既没有 runId 也没有 conversationId 就没有归属，不写（否则是孤儿行）
  if (!runId && !conversationId) return;

  try {
    await prisma.agentToolCall.createMany({
      data: calls.map((call, index) => ({
        runId: runId ?? null,
        conversationId: conversationId ?? null,
        stepId: stepId ?? null,
        stepNumber,
        toolName: call.toolName,
        status: call.status,
        idempotencyKey: `${runId ?? conversationId}:${stepNumber}:${index}`,
        input: toJson(call.input),
        output: call.output === undefined ? undefined : toJson(call.output),
        error: call.error ?? null,
        startedAt: new Date(),
        completedAt: new Date(),
      })),
      skipDuplicates: true,
    });
  } catch (err) {
    console.error("[Audit] 工具调用审计写入失败（不影响对话）:", err);
  }
}

/**
 * Prisma 的 Json 字段不接受 undefined / 函数 / class 实例。
 * 这里统一过一遍 JSON 序列化，序列化不了就降级成字符串，保证写入不会炸。
 */
function toJson(value: unknown) {
  if (value === undefined || value === null) return undefined;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return { unserializable: String(value) };
  }
}
