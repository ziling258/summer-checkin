import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { runLearningAgent } from "@/lib/agent";
import { createWeeklyReportNotification } from "@/lib/agent/weekly";
import { getApiConfigSummary } from "@/lib/ai-config";
import { MissingApiConfigError } from "@/lib/model-pool";
import { startOfLocalDay } from "@/lib/date";

/**
 * Authenticated single-user daily agent check triggered by DailyAgentCheck on client mount.
 * Replaces the broken unauthenticated client call to /api/agent/cron/daily (which requires CRON_SECRET).
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const todayStart = startOfLocalDay();

    const existingDailyRun = await prisma.agentRun.findFirst({
      where: {
        userId: user.id,
        mode: { in: ["daily", "review"] },
        createdAt: { gte: todayStart },
      },
      select: { id: true, status: true },
    });

    if (existingDailyRun) {
      return NextResponse.json({
        success: true,
        skipped: true,
        reason: "already_ran",
        status: existingDailyRun.status,
      });
    }

    const apiConfig = await getApiConfigSummary(user.id);
    if (!apiConfig.configured) {
      return NextResponse.json({
        success: true,
        skipped: true,
        reason: "api_not_configured",
      });
    }

    const now = new Date();
    const isSunday = now.getDay() === 0;
    if (isSunday) {
      await createWeeklyReportNotification(user.id).catch((err) => {
        console.warn("[DailyCheck] 周报生成失败:", err);
      });
    }

    const result = await runLearningAgent(user.id, {
      mode: isSunday ? "review" : "daily",
      persist: true,
    });

    return NextResponse.json({
      success: true,
      skipped: false,
      status: result.status,
    });
  } catch (error) {
    if (error instanceof MissingApiConfigError) {
      return NextResponse.json({
        success: true,
        skipped: true,
        reason: "api_not_configured",
      });
    }
    console.error("[DailyCheck] 失败:", error);
    return NextResponse.json(
      { error: "Daily agent check failed" },
      { status: 500 }
    );
  }
}
