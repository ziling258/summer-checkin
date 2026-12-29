// ============================================================
// 学习统计查询（getStudyStats 工具 + /api/ai 服务端注入共用）
//
// 打卡仅为小岛到访计数：不含时长/科目/心情（签到界面没有对应输入，
// 番茄钟专注数据也尚未接入）。所以这里只统计真正可靠的数据：
// 打卡次数、今日打卡、连续天数、活跃计划进度。
// ============================================================

import { endOfDay, startOfDay } from "date-fns";
import { checkinDays, currentStreak } from "@/lib/checkin-calendar";
import { prisma } from "@/lib/prisma";

export interface StudyStatsData {
  totalCheckins: number;
  todayCount: number;
  streak: number;
  activePlans: { name: string; progress: number }[];
}

export async function getStudyStatsData(userId: string): Promise<StudyStatsData> {
  const now = new Date();
  const todayStart = startOfDay(now);
  const [allCheckins, activePlans] = await Promise.all([
    prisma.checkin.findMany({
      where: { userId, checkinDate: { lte: endOfDay(now) } },
      select: { checkinDate: true },
    }),
    prisma.plan.findMany({
      where: { userId, status: "active" },
      include: { tasks: { select: { status: true } } },
    }),
  ]);

  return {
    totalCheckins: allCheckins.length,
    todayCount: allCheckins.filter((record) => record.checkinDate >= todayStart).length,
    streak: currentStreak(checkinDays(allCheckins, now), now),
    activePlans: activePlans.map((plan) => {
      const total = plan.tasks.length;
      const done = plan.tasks.filter((t) => t.status === "done").length;
      return {
        name: plan.name,
        progress: total > 0 ? Math.round((done / total) * 100) : 0,
      };
    }),
  };
}
