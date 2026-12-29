// ============================================================
// 本地日期工具
//
// 为什么需要这个文件：
// 项目里原来到处用 `new Date().toISOString().slice(0, 10)` 取"今天"，
// 但 toISOString() 返回的是 UTC 时间。服务器/容器跑在 Asia/Shanghai（UTC+8）时，
// 本地时间 00:00–07:59 的 toISOString() 仍然是"前一天"，
// 于是「今天打卡」被算成「昨天」，连续打卡天数在这个窗口里会莫名断掉。
//
// 正确做法：拿本地时区（服务器已通过 TZ=Asia/Shanghai 固定）的年月日拼字符串。
// 全部日期键统一走这里，避免 UTC / 本地混用。
// ============================================================

/** 把 Date 转成本地时区的 "YYYY-MM-DD"。 */
export function formatLocalDate(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 本地时区今天 00:00:00.000 的 Date。 */
export function startOfLocalDay(d: Date = new Date()): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** 本地时区本周一 00:00:00.000 的 Date（周一为一周第一天）。 */
export function startOfLocalWeek(d: Date = new Date()): Date {
  const copy = startOfLocalDay(d);
  // getDay(): 周日=0，周一=1 … 周六=6，换算成"距本周一几天"
  copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
  return copy;
}

/** 本地时区 N 天前的 00:00:00.000。 */
export function daysAgoLocal(days: number, from: Date = new Date()): Date {
  const copy = startOfLocalDay(from);
  copy.setDate(copy.getDate() - days);
  return copy;
}
