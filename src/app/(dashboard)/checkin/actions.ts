"use server";

import { dayKey } from "@/lib/checkin-calendar";
import { requireAuth } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { startOfDay, endOfDay } from "date-fns";
import type { ActionResult } from "@/types";
// 注意：Server Action 绝对不能从带 "use client" 的文件导入值，
// 所以这里从纯共享模块读取 getSceneCopy / SceneType。
import {
  getSceneCopy,
  asSceneType,
  type SceneType,
} from "@/lib/scene-meta";

export async function dailyCheckin(mood?: string, scene?: SceneType): Promise<ActionResult<{ created: boolean }>> {
  const user = await requireAuth();
  try {
    const now = new Date();
    const todayStart = startOfDay(now);
    const todayEnd = endOfDay(now);

    // 今天是否已签到
    const existing = await prisma.checkin.findFirst({
      select: { id: true },
      where: {
        userId: user.id,
        checkinDate: { gte: todayStart, lte: todayEnd },
      },
    });

    if (existing) {
      return { success: true, data: { created: false } };
    }

    // 根据场景决定签到记录文案（没传或非法就兜底雨林，不阻塞正常签到）
    const safeScene = scene ? asSceneType(scene) : null;
    const visitRecordText = safeScene
      ? getSceneCopy(safeScene).visitRecordText
      : "到访雨林";

    // 两个标签页可能同时通过上面的检查。用主键约束保证每天只写一条手动签到，
    // 保留任务自动打卡自己的 ID，同一天仍可完成多个不同任务。
    const { count } = await prisma.checkin.createMany({
      skipDuplicates: true,
      data: {
        id: `daily-${user.id}-${dayKey(now)}`,
        userId: user.id,
        content: visitRecordText,
        hours: 0,
        mood: mood ?? null,
        checkinDate: now,
      },
    });

    revalidatePath("/checkin");
    revalidatePath("/dashboard");
    revalidatePath("/statistics");

    return { success: true, data: { created: count > 0 } };
  } catch (error) {
    console.error("[dailyCheckin] 失败:", error);
    return {
      success: false,
      error: "签到失败，请稍后重试",
    };
  }
}
