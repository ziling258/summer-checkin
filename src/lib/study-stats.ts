import {startOfLocalWeek} from './date';
import { endOfDay, startOfDay } from "date-fns";
import { checkinDays, currentStreak } from "@/lib/checkin-calendar";
import { prisma } from "@/lib/prisma";

export interface StudyStatsData {
  totalCheckins: number;
  focus: {
    todayMinutes: number;
    weekMinutes: number;
    totalMinutes: number;
    weekSessions: number;
    bySubject: Record<string, number>;
  };
  todayCount: number;
  streak: number;
  activePlans: { name: string; progress: number }[];
}

export async function getStudyStatsData(userId: string): Promise<StudyStatsData> {
  const now = new Date();
  const todayStart = startOfDay(now);
  const weekStart = startOfLocalWeek(now);
  const [allCheckins, activePlans, sessions, total] = await Promise.all([
    prisma.checkin.findMany({
      where: { userId, checkinDate: { lte: endOfDay(now) } },
      select: { checkinDate: true },
    }),
    prisma.plan.findMany({
      where: { userId, status: "active" },
      include: { tasks: { select: { status: true } } },
    }),
    prisma.studyRecord.findMany({
      where: { userId, date: { gte: weekStart, lte: now }, checkinId: { startsWith: "focus-" } },
      select: { subject: true, date: true, totalMinutes: true },
    }),
    prisma.studyRecord.aggregate({
      where: { userId, checkinId: { startsWith: "focus-" } },
      _sum: { totalMinutes: true },
    }),
  ]);
  const subjects = new Map<string, number>();
  let weekMinutes = 0,
    todayMinutes = 0;
  for (const s of sessions) {
    const name = s.subject || "未分类";
    subjects.set(name, (subjects.get(name) ?? 0) + s.totalMinutes);
    weekMinutes += s.totalMinutes;
    if (s.date >= todayStart) todayMinutes += s.totalMinutes;
  }
  return {
    focus: {
      todayMinutes,
      weekMinutes,
      totalMinutes: total._sum.totalMinutes ?? 0,
      weekSessions: sessions.length,
      bySubject: Object.fromEntries(subjects),
    },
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
