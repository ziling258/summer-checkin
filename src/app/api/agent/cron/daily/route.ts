// ============================================================
// Phase 3: Daily Agent Cron — 完整调度系统
//
// 升级内容：
// ① 支持 AgentSchedule — 按用户配置决定是否运行（Phase 3）
// ② 通知投递 — Agent 运行后自动生成 Notification（Phase 3）
// ③ 周度报告 — 每周日生成学习周报（Phase 3）
// ④ 通知清理 — 自动清理 30 天前的已读通知（Phase 3）
//
// 触发方式：GET /api/agent/cron/daily
// 安全机制：CRON_SECRET Bearer Token
// ============================================================

import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { runLearningAgent } from "@/lib/agent";
import { createWeeklyReportNotification } from "@/lib/agent/weekly";
import { cleanupOldNotifications } from "@/lib/notification";
import { cleanupColdMemories } from "@/lib/memory";

export async function GET(request: NextRequest) {
  // ============================================================
  // 安全校验（默认拒绝）
  //
  // 原实现是 `if (expectedSecret && ...)` —— CRON_SECRET 未配置时整个校验被短路，
  // 而 proxy.ts 又特意放行了 /api/agent/cron，等于任何人 GET 一下就能触发
  // 全体用户的 Agent 运行（含真实 LLM 调用）。
  // 现在改为：没配置就明确拒绝，并要求 Bearer 与之恒定时间比对。
  // ============================================================
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret) {
    console.error("[Cron] 未配置 CRON_SECRET，拒绝执行（请在 .env 设置后重启）");
    return NextResponse.json(
      { error: "Cron is not configured. Set CRON_SECRET." },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const provided = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!safeEqual(provided, expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const isSunday = now.getDay() === 0; // 周日生成周报
  console.log(`[Cron] ====== 每日 Agent 运行开始 (${now.toISOString()}) ======`);

  // 汇总统计
  let totalUsers = 0;
  let agentSucceeded = 0;
  let agentFailed = 0;
  let notificationsCreated = 0;
  let reportsGenerated = 0;
  let oldNotifsCleaned = 0;
  let coldMemoriesCleaned = 0;

  try {
    // ============================================================
    // 1. 查找需要运行的用户（Phase 3：AgentSchedule 优先）
    // ============================================================

    // 1a. 查找今天有调度配置的用户
    const todayHour = now.getHours().toString().padStart(2, "0");
    const todayMinute = now.getMinutes().toString().padStart(2, "0");
    const timePattern = `${todayMinute} ${todayHour} * * *`;

    const scheduledUsers = await prisma.agentSchedule.findMany({
      where: {
        enabled: true,
        OR: [
          { cron: timePattern },
          // 宽松匹配：cron 分钟字段为 *（每小时）且小时字段匹配
          { cron: { startsWith: `* ${todayHour}` } },
        ],
      },
      select: { userId: true, type: true, id: true },
    });

    console.log(
      `[Cron] 调度匹配: ${scheduledUsers.length} 个用户 (time: ${timePattern})`
    );

    // 1b. 回退：如果没有调度配置，使用活跃计划用户（Phase 1 策略）
    let userIds: string[] = scheduledUsers.map((s) => s.userId);

    if (userIds.length === 0) {
      console.log("[Cron] 无调度匹配用户，回退为活跃计划用户策略");
      const activePlanUsers = await prisma.plan.findMany({
        where: { status: "active" },
        select: { userId: true },
        distinct: ["userId"],
      });
      userIds = activePlanUsers.map((p) => p.userId);
    }

    // 去重
    userIds = [...new Set(userIds)];
    totalUsers = userIds.length;

    console.log(`[Cron] 共 ${totalUsers} 个用户需要处理`);

    // ============================================================
    // 2. 为每个用户运行 Agent
    //
    // 串行实现在用户量上来后会撞反代超时（单用户一次 LLM 调用常见 10-40s，
    // Nginx 默认 proxy_read_timeout 60s），因此改为固定并发 + 时间预算：
    //  - 并发数刻意压低（默认 3），避免同时打满模型侧限流
    //  - 预算用尽后不再启动新用户，但明确记录未处理数量，不再静默丢弃
    // ============================================================
    const AGENT_CONCURRENCY = Math.max(
      1,
      Number(process.env.AGENT_CRON_CONCURRENCY ?? 3)
    );
    const TIME_BUDGET_MS = Math.max(
      10_000,
      Number(process.env.AGENT_CRON_TIME_BUDGET_MS ?? 45_000)
    );
    const deadline = Date.now() + TIME_BUDGET_MS;

    let processedUsers = 0;
    let skippedByDeadline = 0;

    await forEachWithConcurrency(userIds, AGENT_CONCURRENCY, async (userId) => {
      if (Date.now() > deadline) {
        skippedByDeadline++;
        return;
      }

      try {
        // 周日：先生成本周学习周报（真实周度汇总，不依赖 LLM 是否产出报告动作）
        if (isSunday) {
          const weekly = await createWeeklyReportNotification(userId);
          if (weekly) reportsGenerated++;
        }

        const result = await runLearningAgent(userId, {
          mode: isSunday ? "review" : "daily",
          persist: true,
        });

        if (result.status !== "at_risk" || result.error === undefined) {
          agentSucceeded++;
        } else {
          agentFailed++;
        }

        // 统计通知数（由 executeAction 自动生成）
        notificationsCreated += result.executedActions.filter(
          (a) => a.success && (a.type === "SEND_REMINDER" || a.type === "ENCOURAGE")
        ).length;

        // 统计报告数
        reportsGenerated += result.executedActions.filter(
          (a) => a.success && a.type === "GENERATE_REPORT"
        ).length;

        processedUsers++;
        console.log(
          `[Cron] 用户 ${userId.slice(0, 8)}: status=${result.status}, actions=${result.executedActions.length}`
        );
      } catch (error) {
        agentFailed++;
        const message = error instanceof Error ? error.message : "运行异常";
        console.error(`[Cron] 用户 ${userId.slice(0, 8)} 失败:`, message);
      }
    });

    if (skippedByDeadline > 0) {
      console.warn(
        `[Cron] 时间预算 ${TIME_BUDGET_MS}ms 用尽：本轮处理 ${processedUsers}/${userIds.length}，` +
          `${skippedByDeadline} 个用户顺延到下次调度`
      );
    }

    // ============================================================
    // 3. 更新 AgentSchedule.lastRunAt / nextRunAt
    // ============================================================
    if (scheduledUsers.length > 0) {
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(9, 0, 0, 0); // 默认下次运行：明天 9:00

      for (const schedule of scheduledUsers) {
        await prisma.agentSchedule
          .update({
            where: { id: schedule.id },
            data: {
              lastRunAt: now,
              nextRunAt: tomorrow,
            },
          })
          .catch(() => {});
      }
    }

    // ============================================================
    // 4. 清理旧通知（30 天前的已读通知）
    //    纯数据库操作、单用户毫秒级，处理全部用户。
    //    原实现 slice(0, 50) 会把第 51 个之后的用户永久跳过且不留任何日志。
    // ============================================================
    await forEachWithConcurrency(userIds, CLEANUP_CONCURRENCY, async (userId) => {
      try {
        oldNotifsCleaned += await cleanupOldNotifications(userId, 30);
      } catch {
        // 跳过失败的用户
      }
    });

    // ============================================================
    // 5. 冷记忆淘汰（长期未使用 + 低重要性的记忆）
    // ============================================================
    await forEachWithConcurrency(userIds, CLEANUP_CONCURRENCY, async (userId) => {
      try {
        const result = await cleanupColdMemories(userId);
        coldMemoriesCleaned += result.deleted;
      } catch {
        // 跳过失败的用户
      }
    });

    // ============================================================
    // 完成
    // ============================================================
    console.log(
      `[Cron] ====== 结束: ${agentSucceeded}成功/${agentFailed}失败 | ` +
      `通知${notificationsCreated}条 | 报告${reportsGenerated}份 | ` +
      `清理${oldNotifsCleaned}条旧通知 | 淘汰${coldMemoriesCleaned}条冷记忆 ======`
    );

    return NextResponse.json({
      success: true,
      timestamp: now.toISOString(),
      isSunday,
      stats: {
        totalUsers,
        processedUsers,
        skippedByDeadline,
        agentSucceeded,
        agentFailed,
        notificationsCreated,
        reportsGenerated,
        oldNotifsCleaned,
        coldMemoriesCleaned,
      },
    });
  } catch (error) {
    console.error("[Cron] 整体异常:", error);
    return NextResponse.json(
      {
        error: "Cron job failed",
        detail: error instanceof Error ? error.message : "未知错误",
      },
      { status: 500 }
    );
  }
}

/**
 * 恒定时间字符串比较，避免通过响应耗时逐字节爆破 secret。
 * timingSafeEqual 要求等长 buffer，长度不等直接返回 false（长度本身不敏感）。
 */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** 清理类操作的并发数：纯 DB 操作，可以比 LLM 调用高一些 */const CLEANUP_CONCURRENCY = Math.max(
  1,
  Number(process.env.AGENT_CRON_CLEANUP_CONCURRENCY ?? 5)
);

/**
 * 固定并发执行器（不引入 p-limit 之类的依赖）。
 *
 * 用共享游标让 N 个 worker 自行取下一个下标，任一 worker 完成后立即接下一个任务，
 * 比"分块 + Promise.all"更紧凑：不会出现某块里一个慢任务拖住整块的问题。
 */
async function forEachWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = cursor++;
        if (index >= items.length) return;
        await worker(items[index]);
      }
    })
  );
}
