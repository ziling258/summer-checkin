import { choices, selectAssistant, buildHistory, routeTools, toolLabels } from "@/lib/assistant-context";
import type { RoomCommand } from "@/lib/room-command";
// ============================================================
// Day 7 新增：
// ① isStepCount       — 控制多步调用，Tool Calling 需要 ≥2 步
// ② createStudyTools  — 工厂函数，为当前用户创建学习助手工具
// ③ tools             — streamText 的 tools 参数，让 LLM 调用项目功能
//
// Day 13 新增：长期记忆
// ④ 注入记忆          — streamText 前查询 UserMemory 拼入 system prompt
// ⑤ 提取记忆          — onEnd 中 fire-and-forget 用 AI 提取新记忆
//
// Day 16 新增：RAG 知识库
// ⑥ RAG 工具          — searchKnowledgeBase 搜索知识库文档
// ⑦ RAG 注入          — 主动检索知识库，结果拼入 system prompt
//
// Day 22 新增：Agent Workflow
// ⑧ Agent 工具        — breakdownPlanTasks, getPlanTasks, updateTaskStatus, getTodayTasks
// ⑨ 增至 10 步        — Agent 工作流需要更多 LLM 步骤
// ============================================================

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth-utils";
import { getDeepThinkOptions, generateChatTitle, SYSTEM_PROMPT } from "@/lib/deepseek";
import { prisma } from "@/lib/prisma";
import { createTextStreamResponse, isStepCount } from "ai";
import {
  streamTextWithFallback,
  isQuotaError,
  MissingApiConfigError,
  describeApiError,
} from "@/lib/model-pool";
import { hasChatConfig } from "@/lib/ai-config";
import { assertInteractiveUsageAllowed, UsageLimitError, ENERGY_DOWN_MESSAGE } from "@/lib/usage";
import { createStudyTools, createRAGTool, createAgentTools, createTodoTools } from "@/lib/tools";
import { createStudioTools } from "@/lib/tools/studio-tools";
import { recordToolCalls } from "@/lib/agent/audit";
import {
  getRelevantMemories,
  formatMemoriesForPrompt,
  extractAndSaveMemories,
  touchMemories,
} from "@/lib/memory";
import { z } from "zod";

/**
 * /api/ai 的入参契约。
 *
 * 以前这里是 4 个 `as` 断言：body 传 `deepThink: "false"`（字符串）或
 * `messages[0].content` 传对象，都能一路带进 streamText 才炸，
 * 报错栈指向 SDK 内部，根本看不出是入参问题。
 * 改成 zod 后，错误在入口就被挡住，并且能告诉前端哪个字段不对。
 */
const AiRequestBody = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(50_000),
      }),
    )
    .min(1, "至少需要一条消息"),
  conversationId: z.string().min(1).optional(),
  assistant: z.enum(choices).default("auto"),
  deepThink: z.boolean().optional(),
  studioContext: z
    .object({
      kind: z.enum(["plan", "doc"]).optional(),
      refId: z.string().optional(),
      // 整篇文档会被拼进 system prompt，限制大小防止把上下文打爆
      document: z.string().max(200_000).optional(),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // 交互式面：每日限额早检（超限抛 UsageLimitError，由外层 catch 流式返回友好文本；不建会话不写库）
    await assertInteractiveUsageAllowed(user.id);

    // 用别人的 Key 跑不了，先确认这个人自己有配置；否则直接给一句能落地的指引，
    // 不去建会话、不写库、不消耗任何额度
    if (!(await hasChatConfig(user.id))) {
      return NextResponse.json(
        {
          error: "还没有配置自己的 API，请到「主页 → API 设置」填入你的 Key",
          code: "NO_API_CONFIG",
        },
        { status: 428 },
      );
    }

    const rawBody = await request.json();
    const parsed = AiRequestBody.safeParse(rawBody);
    if (!parsed.success) {
      // 字段级错误返回给前端，避免坏入参一路带到 streamText 才炸
      const issue = parsed.error.issues[0];
      return NextResponse.json(
        { error: `参数不合法：${issue?.path.join(".") || "body"} ${issue?.message ?? ""}`.trim() },
        { status: 400 },
      );
    }
    const { messages, conversationId, deepThink, studioContext } = parsed.data;

    const lastUserMsg = messages[messages.length - 1];
    if (lastUserMsg.role !== "user") return Response.json({ error: "请发送用户消息" }, { status: 400 });
    // 如果没有 conversationId，自动创建一个新对话
    let activeConversationId = conversationId;
    if (!activeConversationId) {
      const lastMessage = messages[messages.length - 1];
      const title = await generateChatTitle(lastMessage.content, user.id);

      const conversation = await prisma.conversation.create({
        data: {
          userId: user.id,
          title,
        },
      });
      activeConversationId = conversation.id;
    }

    if (
      conversationId &&
      !(await prisma.conversation.findFirst({
        where: { id: conversationId, userId: user.id },
        select: { id: true },
      }))
    )
      return Response.json({ error: "找不到对话" }, { status: 404 });
    const previous = conversationId
      ? await prisma.conversationMessage.findMany({
          where: { conversationId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
          select: { role: true, content: true },
        })
      : [];
    const history = previous.length
      ? previous
          .reverse()
          .flatMap((m) =>
            m.role === "user" || m.role === "assistant"
              ? [{ role: m.role as "user" | "assistant", content: m.content }]
              : [],
          )
      : messages.slice(0, -1);
    const query = lastUserMsg.content;
    const followup = /^(继续|好的?|可以|确认|就这样|再来|接着|第二个|帮我做)[。！!？?]*$/.test(
      query.trim(),
    );
    const assistant = selectAssistant(
      parsed.data.assistant,
      followup ? (history.filter((m) => m.role === "user").slice(-1)[0]?.content ?? query) : query,
    );
    const truncatedMessages = buildHistory(history, lastUserMsg);
    await prisma.conversationMessage.create({
      data: {
        conversationId: activeConversationId,
        role: "user",
        content: lastUserMsg.content,
      },
    });

    // 本地向量服务冷启动时不阻塞对话，改用重要性与近期评分。
    const memories =
      (await Promise.race([
        getRelevantMemories(user.id, 8, query.slice(0, 512)),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ])) ?? (await getRelevantMemories(user.id, 8));
    const memoryPrompt = formatMemoriesForPrompt(memories);

    // 标记记忆被检索使用（用于冷淘汰：不用的记忆会被清理）
    touchMemories(memories.map((m) => m.id)).catch(() => {});

    // 最近对话摘要：createPlan 后台生成计划文档时作为个性化上下文（截断，控制成本）
    const conversationHint = truncatedMessages
      .slice(-6)
      .map((m) => `${m.role === "user" ? "用户" : "雨宝"}: ${m.content.slice(0, 200)}`)
      .join("\n");

    // ============================================================
    // Day 16 知识库检索：不再主动注入
    // 交给 AI 通过 searchKnowledgeBase 工具自行判断是否检索，
    // 避免寒暄/闲聊消息也白白做向量检索拖慢回复
    // ============================================================

    // ============================================================
    // Phase 3/4 文档工作室：注入当前文档上下文 + 文档修改工具
    // ============================================================
    let studioPrompt = "";
    let studioTools = {};
    const studioKind = studioContext?.kind;
    const studioRefId = studioContext?.refId;
    if (
      (studioKind === "plan" || studioKind === "doc") &&
      studioRefId &&
      typeof studioContext?.document === "string"
    ) {
      if (studioKind === "plan") {
        const plan = await prisma.plan.findFirst({
          where: { id: studioRefId, userId: user.id },
          select: { id: true, name: true },
        });
        if (plan) {
          studioTools = createStudioTools(user.id, {
            kind: "plan",
            id: plan.id,
          });
          studioPrompt = [
            `用户正在文档工作室里编辑学习计划「${plan.name}」的 Markdown 文档，完整内容如下：`,
            "",
            studioContext.document,
            "",
            "你可以调用工具直接修改它：调整计划信息用 updatePlanInfo；修改文档内容用 updateDocument（必须传完整的修改后文档）。",
            "涉及任务时，请同步修改文档中「## 任务安排」段落的任务行。",
          ].join("\n");
        }
      } else {
        const doc = await prisma.document.findFirst({
          where: { id: studioRefId, userId: user.id },
          select: { id: true, title: true },
        });
        if (doc) {
          studioTools = createStudioTools(user.id, { kind: "doc", id: doc.id });
          studioPrompt = [
            `用户正在文档工作室里编辑文档「${doc.title}」的 Markdown 内容，完整内容如下：`,
            "",
            studioContext.document,
            "",
            "你可以用 updateDocument 工具直接修改这份文档（必须传完整的修改后文档）。",
          ].join("\n");
        }
      }
    }

    // ============================================================
    // 用户个人资料名字注入
    // 聊天系统提示词带上用户设置的名字，设置页改名立即生效；
    // 用户在当前对话里明确要求换称呼时，以用户最新说的为准。
    // ============================================================
    const userNamePrompt = user.name
      ? [
          `## 用户名字`,
          `用户设置里的名字是「${user.name}」，称呼用户时优先用这个名字。`,
          `如果用户在这段对话中明确说要换别的称呼，以用户最新说的为准。`,
        ].join("\n")
      : "";

    const fullSystem = [
      SYSTEM_PROMPT,
      userNamePrompt,
      studioPrompt,
      memoryPrompt.slice(0, 3500),
      studioContext ? "" : assistant.instruction,
    ]
      .filter(Boolean)
      .join("\n\n");

    // ============================================================
    // Day 3 核心：streamText 替代 getAIResponse
    // ① streamText() 返回一个流式结果，AI 的每个 token 实时产出
    // ② onEnd 回调 — 流+工具全部完成后触发，保存 AI 回复到 DB
    // ③ toTextStreamResponse() — 将流包装成 HTTP Response 返回给前端
    //
    // Day 7 新增：Tool Calling — 让 AI 操作项目已有功能
    // ④ tools      — createStudyTools(userId) 为当前用户创建工具
    //                 AI 可以：创建计划、查询计划、查询打卡记录
    // ⑤ stopWhen   — isStepCount(5) 允许多步调用：
    //                 Step 1: LLM 判断 → 调用 tool → execute 写入 DB
    //                 Step 2: LLM 基于 tool 结果 → 生成自然语言回复
    //                 （默认 isStepCount(1) 无法完成 Tool Calling 闭环）
    // ============================================================
    // 走模型池 HIGH 档（agent/文档），免费额度耗尽自动降级到下一个模型
    const receipts: string[] = [];
    const summary = () =>
      !studioContext && receipts.length ? "\n\n_操作记录 · " + receipts.join(" · ") + "_" : "";
    const pending: RoomCommand = {};
    const marker = crypto.randomUUID();
    const { stream } = await streamTextWithFallback(
      "high",
      (_entry, model) => ({
        model,
        system: fullSystem,
        providerOptions: getDeepThinkOptions(deepThink ?? false),
        messages: truncatedMessages,
        // Day 7: 学习工具 + Day 16: RAG 知识库工具 + Day 22: Agent Workflow 工具
        // Phase 1: Coach 工具（学习分析 + 计划调整）
        tools: routeTools(
          {
            // 在文档工作室里编辑已有计划/文档时，不给 createPlan，避免 AI 新建重复计划；
            // 聊天场景把最近对话 + 长期记忆带给 createPlan，用于后台生成个性化计划文档
            ...createStudyTools(
              user.id,
              studioContext
                ? { excludeCreatePlan: true }
                : {
                    conversation: conversationHint,
                    memories: memoryPrompt,
                    dispatch: (cmd) => {
                      Object.assign(pending, cmd);
                    },
                  },
            ),
            ...createRAGTool(user.id),
            ...createAgentTools(user.id),
            ...createTodoTools(user.id),
            ...studioTools,
          },
          assistant.role,
          !!studioContext,
        ),
        // Day 7: 允许多步 — 默认 1 步不够 Tool Calling 闭环
        // Day 22: 增至 10 步 — Agent Workflow 需要更多步骤（规划→拆分→检查）
        stopWhen: isStepCount(10),
        // Day 7 调试：观察每一步的执行情况
        onStepEnd: (step) => {
          console.log(
            `[AI] Step | finishReason=${step.finishReason} | ` +
              `text=${step.text?.length ?? 0}chars | ` +
              `toolCalls=${step.toolCalls?.length ?? 0} | ` +
              `toolResults=${step.toolResults?.length ?? 0}`,
          );
          // 审计：把这一步的工具调用和结果落库，事后能回答
          // "是哪个模型、第几步、用什么参数改了数据库"。
          // 工具抛错时 SDK 会把错误放进 toolResult.output，这里据此标记 status。
          const results = new Map((step.toolResults ?? []).map((r) => [r.toolCallId, r]));
          void recordToolCalls({
            conversationId: activeConversationId,
            stepNumber: step.stepNumber,
            calls: (step.toolCalls ?? []).map((call) => {
              const result = results.get(call.toolCallId);
              const failed =
                !result ||
                isToolError(result.output) ||
                (typeof result.output === "object" &&
                  result.output !== null &&
                  "success" in result.output &&
                  result.output.success === false);
              receipts.push((toolLabels[call.toolName] ?? call.toolName) + (failed ? "未完成" : "完成"));
              return {
                toolName: call.toolName,
                input: call.input,
                output: result?.output,
                error: failed ? extractToolError(result?.output) : undefined,
                status: failed ? "error" : "success",
              } as const;
            }),
          });
        },
        // Day 7 修复：onEnd 替代废弃的 onFinish
        // ① onEnd 确保所有 tool execution 完成后才回调
        // ② text 为空时从 steps 兜底取最后一步的文本
        // ③ try-catch 避免单个 DB 失败导致静默中断
        onEnd: async ({ text, steps }) => {
          // 兜底：text 可能为空（tool calling 场景），从 steps 获取
          const finalText = text || steps?.at(-1)?.text || "";

          if (!finalText || !activeConversationId) {
            console.warn("[AI] onEnd: no text or no conversationId, 跳过保存", {
              hasText: !!finalText,
              hasConversationId: !!activeConversationId,
            });
            return;
          }

          console.log(
            `[AI] onEnd: 保存 AI 回复 (${finalText.length} 字符) → conversation:${activeConversationId}`,
          );

          try {
            await prisma.conversationMessage.create({
              data: {
                conversationId: activeConversationId,
                role: "assistant",
                content: finalText + summary(),
              },
            });

            await prisma.conversation.update({
              where: { id: activeConversationId },
              data: { updatedAt: new Date() },
            });

            await prisma.aIHistory.create({
              data: {
                userId: user.id,
                message: lastUserMsg.content,
                response: finalText,
              },
            });

            console.log("[AI] onEnd: 保存成功 ✅");

            // ============================================================
            // Day 13: fire-and-forget 提取长期记忆
            // ============================================================
            extractAndSaveMemories(user.id, lastUserMsg.content, finalText).catch((err) =>
              console.error("[Memory] 后台提取失败:", err),
            );
          } catch (err) {
            console.error("[AI] onEnd: 数据库写入失败", err);
          }
        },
      }),
      {
        userId: user.id,
        surface: studioContext ? "studio" : "agent",
        enforce: true,
      },
      studioContext
        ? undefined
        : (name) => "\n\n_正在处理 · " + (toolLabels[name] ?? "学习工具") + "_\n\n",
    );

    // 单独的随机边界由服务端生成，聊天文本无法伪造工具回执。历史对话不重放操作。
    const output = stream.pipeThrough(
      new TransformStream<string, string>({
        transform(chunk, controller) {
          controller.enqueue(chunk);
        },
        flush(controller) {
          if (summary()) controller.enqueue(summary());
          if (Object.keys(pending).length) controller.enqueue(marker + JSON.stringify(pending));
        },
      }),
    );
    return createTextStreamResponse({
      stream: output,
      headers: {
        "X-Assistant": assistant.role,
        "X-Room-Marker": marker,
        "X-Conversation-Id": activeConversationId,
        "Access-Control-Expose-Headers": "X-Conversation-Id",
      },
    });
  } catch (error) {
    // 没配 Key：给一句能直接照做的指引，不必让前端猜 500 是什么意思
    if (error instanceof MissingApiConfigError) {
      return NextResponse.json({ error: error.message, code: "NO_API_CONFIG" }, { status: 428 });
    }
    // 每日精力用完（UsageLimitError）或余额/配额不足（isQuotaError）：
    // 统一流式返回「我宕机了，呃啊」，前端照常渲染为雨宝的回复
    if (error instanceof UsageLimitError || isQuotaError(error)) {
      return limitStreamResponse(ENERGY_DOWN_MESSAGE);
    }
    // Key 填错 / 端点连不上 / 模型名不对：把原因翻译成人话，前端直接展示
    console.error("AI API error:", error);
    return NextResponse.json({ error: describeApiError(error) }, { status: 502 });
  }
}

/** 把一段文本包装成流式响应（雨宝没精力时的友好提示） */
function limitStreamResponse(message: string) {
  const stream = new ReadableStream<string>({
    start(controller) {
      controller.enqueue(message);
      controller.close();
    },
  });
  return createTextStreamResponse({ stream });
}

// ---- 工具结果判错（审计用）----

/**
 * 判断一个 tool-result 的 output 是不是"抛错"。
 * AI SDK 在工具 throw 时会把结果包成 `{ type: "text", value }` 或
 * `{ success: false, error }` 之类的形态，这里做尽量宽松的判定：
 * 只要带 error 字段、或 success === false，就当作失败。
 */
function isToolError(output: unknown): boolean {
  if (!output || typeof output !== "object") return false;
  const obj = output as Record<string, unknown>;
  if (obj.success === false) return true;
  if (typeof obj.error === "string" && obj.error.length > 0) return true;
  return false;
}

/** 从 tool-result 的 output 里取出错误文本（用于审计落库）。 */
function extractToolError(output: unknown): string | undefined {
  if (!output || typeof output !== "object") return undefined;
  const obj = output as Record<string, unknown>;
  if (typeof obj.error === "string") return obj.error;
  if (typeof obj.message === "string") return obj.message;
  return "工具执行失败";
}
