"use server";
import { z } from "zod";
import { startOfDay, endOfDay, subDays } from "date-fns";
import { dayKey, streakRewards } from "@/lib/checkin-calendar";
import { requireAuth } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getSceneCopy, asSceneType, type SceneType } from "@/lib/scene-meta";
import type { ActionResult } from "@/types";

const details = z.object({
  planId: z.string().min(1).max(100).optional(),
  subject: z.string().trim().max(60).optional(),
  note: z.string().trim().max(200).optional(),
  day: z.string().optional(),
  card: z.enum(["monthly", "reward"]).optional(),
  mood: z.string().trim().max(16).optional(),
});
export async function dailyCheckin(
  mood?: string,
  scene?: SceneType,
  extra: Omit<z.infer<typeof details>, "mood"> = {},
): Promise<ActionResult<{ created: boolean }>> {
  const { id: userId } = await requireAuth();
  const input = details.safeParse({ ...extra, mood });
  if (!input.success) return { success: false, error: "请检查打卡内容" };
  const { planId, subject, note, day } = input.data;
  const now = new Date();
  const date = day
    ? Array.from({ length: 7 }, (_, i) => subDays(now, i + 1)).find((d) => dayKey(d) === day)
    : now;
  if (!date) return { success: false, error: "仅可补签过去七天" };
  try {
    if (planId && !(await prisma.plan.count({ where: { userId, id: planId } })))
      return { success: false, error: "该计划不可用" };
    const range = { gte: startOfDay(date), lte: endOfDay(date) };
    const minutes = await prisma.studyRecord.aggregate({
      where: { userId, date: range, checkinId: { startsWith: "focus-" } },
      _sum: { totalMinutes: true },
    });
    const monthlyId = "makeup-" + userId + "-" + dayKey(now).slice(0, 7);
    const result = await prisma.$transaction(async (tx) => {
      // 同一账号的补签请求串行处理，避免重复扣卡，扣卡和新增足迹一起提交。
      if (day) await tx.$queryRaw`SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE`;
      const existing = await tx.checkin.findFirst({
        where: { userId, checkinDate: range },
        select: { id: true },
      });
      if (existing) return "duplicate";
      const monthlyUsed = day && await tx.checkin.findUnique({
        where: { id: monthlyId }, select: { id: true },
      });
      if (monthlyUsed && input.data.card !== "reward") return "monthlyUsed";
      const reward = Boolean(monthlyUsed);
      const id = day
        ? reward ? "makeup-reward-" + userId + "-" + day : monthlyId
        : "daily-" + userId + "-" + dayKey(now);
      if (reward) {
        const spent = await tx.user.updateMany({
          where: { id: userId, rewardCards: { gt: 0 } },
          data: { rewardCards: { decrement: 1 } },
        });
        if (!spent.count) return "empty";
      }
      const data = {
        id,
        userId,
        planId,
        content: note || getSceneCopy(asSceneType(scene)).visitRecordText,
        hours: (minutes._sum.totalMinutes ?? 0) / 60,
        mood: input.data.mood || null,
        subject: subject || null,
        checkinDate: date,
      };
      if (reward) {
        await tx.checkin.create({ data, select: { id: true } });
        return "created";
      }
      const { count } = await tx.checkin.createMany({ skipDuplicates: true, data });
      return count ? "created" : day ? "monthlyUsed" : "duplicate";
    });
    if (result === "empty") return { success: false, error: "奖励补签卡不足，请刷新后重试" };
    if (result === "monthlyUsed")
      return { success: false, error: "本月补签卡已使用，请刷新后选择奖励卡" };
    for (const path of ["/checkin", "/dashboard", "/statistics"]) revalidatePath(path);
    return { success: true, data: { created: result === "created" } };
  } catch {
    return { success: false, error: "签到失败，请稍后重试" };
  }
}

export async function claimStreakCards(): Promise<ActionResult<{ count: number }>> {
  const { id: userId } = await requireAuth();
  try {
    const now = new Date();
    const [account, records] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { claimedStreakCards: true } }),
      prisma.checkin.findMany({
        where: { userId, checkinDate: { lte: endOfDay(now) } },
        select: { id: true, checkinDate: true },
      }),
    ]);
    const { available, earned } = streakRewards(records, now, account.claimedStreakCards);
    if (!available) return { success: false, error: "暂无待领取的补签卡" };
    // 比较领取前的累计值，两个标签页同时领时只有一次能增加余额。
    const result = await prisma.user.updateMany({
      where: { id: userId, claimedStreakCards: account.claimedStreakCards },
      data: { claimedStreakCards: earned, rewardCards: { increment: available } },
    });
    revalidatePath("/checkin");
    return { success: true, data: { count: result.count ? available : 0 } };
  } catch {
    return { success: false, error: "领取失败，请稍后再试" };
  }
}
