import { getCurrentUser } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { dayKey } from "@/lib/checkin-calendar";
import { csvField } from "@/lib/study-export";
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const userId = user.id;
  const [focus, checkins] = await Promise.all([
    prisma.studyRecord.findMany({
      where: { userId, checkinId: { startsWith: "focus-" } },
      select: {
        date: true,
        subject: true,
        totalMinutes: true,
        plan: { select: { name: true } },
        todo: { select: { title: true } },
      },
      orderBy: { date: "asc" },
    }),
    prisma.checkin.findMany({
      where: { userId },
      select: {
        checkinDate: true,
        subject: true,
        mood: true,
        content: true,
        plan: { select: { name: true } },
      },
      orderBy: { checkinDate: "asc" },
    }),
  ]);
  const csv = new URL(request.url).searchParams.get("format") === "csv";
  const rows = [
    ["类型", "学习日", "时间（UTC）", "分钟", "科目", "计划", "待办", "心情", "手记"],
    ...focus.map((r) => [
      "专注",
      dayKey(r.date),
      r.date.toISOString(),
      r.totalMinutes,
      r.subject,
      r.plan?.name,
      r.todo?.title,
      "",
      "",
    ]),
    ...checkins.map((r) => [
      "打卡",
      dayKey(r.checkinDate),
      r.checkinDate.toISOString(),
      "",
      r.subject,
      r.plan?.name,
      "",
      r.mood,
      r.content,
    ]),
  ];
  return new Response(
    csv
      ? "\ufeff" + rows.map((row) => row.map(csvField).join(",")).join("\r\n")
      : JSON.stringify({ focus, checkins }),
    {
      headers: {
        "Content-Type": csv ? "text/csv;charset=utf-8" : "application/json",
        "Content-Disposition": 'attachment; filename="study.' + (csv ? "csv" : "json") + '"',
        "Cache-Control": "private, no-store",
      },
    },
  );
}
