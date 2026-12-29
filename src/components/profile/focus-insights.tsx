import { startOfWeek, startOfMonth, subMonths, subWeeks } from "date-fns";
import { prisma } from "@/lib/prisma";
export async function FocusInsights({ userId, now }: { userId: string; now: Date }) {
  const month = startOfMonth(now),
    week = startOfWeek(now, { weekStartsOn: 1 });
  const rows = await prisma.studyRecord.findMany({
    where: { userId, date: { gte: subMonths(month, 1), lte: now }, checkinId: { startsWith: "focus-" } },
    select: { date: true, subject: true, totalMinutes: true },
  });
  const sum = (from: Date, to?: Date) =>
    Math.round(
      rows.reduce((n, r) => n + (r.date >= from && (!to || r.date < to) ? r.totalMinutes : 0), 0),
    );
  const groups = new Map<string, number>(),
    times = [0, 0, 0, 0];
  for (const r of rows) {
    if (r.date < month) continue;
    const subject = r.subject || "未分类";
    groups.set(subject, (groups.get(subject) ?? 0) + r.totalMinutes);
    times[Math.floor(r.date.getHours() / 6)] += r.totalMinutes;
  }
  const total = sum(month);
  return (
    <section className="product-panel space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2>学习复盘</h2>
        <div className="flex gap-4 text-xs text-primary">
          <a href="/api/study/export?format=csv" download>
            导出 CSV
          </a>
          <a href="/api/study/export?format=json" download>
            导出 JSON
          </a>
        </div>
      </div>
      <div className="grid gap-6 text-sm sm:grid-cols-2">
        <div>
          <p>
            本周 {sum(week)} 分钟 · 上周 {sum(subWeeks(week, 1), week)} 分钟
          </p>
          <p>
            本月 {total} 分钟 · 上月 {sum(subMonths(month, 1), month)} 分钟
          </p>
          <p className="my-3 text-xs opacity-70">本月专注时段（按结束时间）</p>
          {times.map((n, i) => (
            <div key={i} className="flex items-center gap-2 text-xs">
              <span className="w-14">
                {i * 6}–{i * 6 + 6} 时
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded bg-white/10">
                <div
                  className="h-full bg-primary"
                  style={{ width: (n / Math.max(...times, 1)) * 100 + "%" }}
                />
              </div>
              {Math.round(n)} 分
            </div>
          ))}
        </div>
        <div>
          <p>本月科目占比</p>
          {!groups.size && (
            <p className="my-3 text-xs opacity-60">在专注前填写科目，即可查看时间分配。</p>
          )}
          {[...groups]
            .sort((a, b) => b[1] - a[1])
            .map(([name, n]) => (
              <p key={name} className="mt-2 flex justify-between gap-3 text-xs">
                <span className="truncate">{name}</span>
                <span className="shrink-0">
                  {Math.round(n)} 分钟 · {Math.round((n / Math.max(1, total)) * 100)}%
                </span>
              </p>
            ))}
        </div>
      </div>
    </section>
  );
}
