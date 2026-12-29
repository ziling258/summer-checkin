// ============================================================
// 周度学习周报：显式生成（不依赖 LLM 是否产出 GENERATE_REPORT 动作）
// 周日由 cron daily 调用；用 observe + fallbackAnalysis（纯统计，不耗 LLM）
// 汇总"本周一 ~ 今天"的真实数据，落库为 report 通知。
// 注意：周报按"周"去重、直接落库，不走通用 createNotification 的"每日去重"，
// 否则会被当天已有的任何 report（如每日小结）挤掉。
// ============================================================

import { prisma } from "@/lib/prisma";
import { observe, fallbackAnalysis } from "./runtime";
import { generateWeeklyReport, formatReportAsMarkdown } from "./report";
import { formatLocalDate, startOfLocalWeek } from "@/lib/date";

/**
 * 为用户生成并落库一条"本周学习周报"通知。
 * 返回 null 表示本周已生成过（周度去重跳过）。
 */
export async function createWeeklyReportNotification(userId: string) {
  const now = new Date();
  const weekStartDate = startOfLocalWeek(now);

  // 周度去重：本周已生成过周报则跳过
  const existing = await prisma.notification.findFirst({
    where: {
      userId,
      type: "report",
      title: "本周学习周报",
      createdAt: { gte: weekStartDate },
    },
    select: { id: true },
  });
  if (existing) {
    console.log(`[Weekly] 本周周报已存在，跳过: user=${userId.slice(0, 8)}`);
    return null;
  }

  const context = await observe(userId);
  const analysis = fallbackAnalysis(context);

  // 按天聚合本周打卡：这才是"周报"和"日报"的真正区别。
  // 之前只是把日期标题换成 "起 ~ 止"，内容仍是一天的快照。
  const weekStartKey = formatLocalDate(weekStartDate);
  const todayKey = formatLocalDate(now);
  const checkinDays = new Set(context.recentCheckins.map((c) => c.date));
  const records = await prisma.studyRecord.findMany({
    where: { userId, date: { gte: weekStartDate, lte: now }, checkinId: { startsWith: "focus-" } },
    select: { totalMinutes: true, date: true },
  });
  const dailySummaries: string[] = [
    "本周共专注 " + Math.round(records.reduce((n, x) => n + x.totalMinutes, 0)) + " 分钟",
  ];
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStartDate);
    d.setDate(d.getDate() + i);
    const key = formatLocalDate(d);
    if (key > todayKey) break; // 还没到的日子不列
    // getDay(): 0=周日 → 显示成"周一…周日"
    const weekday = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
    dailySummaries.push(
      (checkinDays.has(key) ? `- ${key} ${weekday}：已打卡 ✅` : `- ${key} ${weekday}：未打卡`) +
        " · 专注 " +
        Math.round(
          records.filter((r) => formatLocalDate(r.date) === key).reduce((n, x) => n + x.totalMinutes, 0),
        ) +
        " 分钟",
    );
  }

  const report = generateWeeklyReport({
    userId,
    context,
    analysis,
    weekStart: weekStartKey,
    weekEnd: todayKey,
    dailySummaries,
  });

  const markdown = formatReportAsMarkdown(report);

  const notification = await prisma.notification.create({
    data: {
      userId,
      type: "report",
      title: "本周学习周报",
      content: markdown,
      actionUrl: "/agent",
    },
  });
  console.log(`[Weekly] 已生成本周学习周报: user=${userId.slice(0, 8)}`);
  return notification;
}
