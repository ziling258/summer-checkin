import {
  addDays,
  eachDayOfInterval,
  endOfYear,
  format,
  startOfWeek,
  startOfYear,
  subDays,
} from "date-fns";

// 与签到写入共用服务器的本地日界线，避免凌晨的记录被 UTC 日期归到昨天。
export function dayKey(date: Date) {
  return format(date, "yyyy-MM-dd");
}

export function checkinDays(records: readonly { checkinDate: Date }[], now: Date) {
  const days = new Set<string>();
  const today = dayKey(now);
  for (const { checkinDate } of records) {
    const key = dayKey(checkinDate);
    if (key <= today) days.add(key);
  }
  return days;
}

// 今天还有机会打卡，缺席一整天才中断。按日历回退也能覆盖夏令时和跨年。
export function currentStreak(days: ReadonlySet<string>, now: Date) {
  let cursor = days.has(dayKey(now)) ? now : subDays(now, 1);
  let count = 0;
  while (days.has(dayKey(cursor))) {
    count++;
    cursor = subDays(cursor, 1);
  }
  return count;
}

// 已解锁的纪念卡保留历史最高纪录，跨年或中断都不会收回。
export function bestStreak(days: ReadonlySet<string>) {
  let last = 0,
    run = 0,
    best = 0;
  for (const day of [...days].sort()) {
    const stamp = Date.parse(day);
    run = stamp - last === 86400000 ? run + 1 : 1;
    best = Math.max(run, best);
    last = stamp;
  }
  return best;
}

export const rewardInterval = 7;

// 同一天的多条任务只算一次。只累计每段连续实签中的完整周期，补签不产生新奖励。
export function streakRewards(
  records: readonly { id: string; checkinDate: Date }[],
  now: Date,
  claimed: number,
) {
  const days = checkinDays(
    records.filter((record) => !record.id.startsWith("makeup-")),
    now,
  );
  let earned = 0;
  for (const key of days) {
    const date = new Date(key + "T12:00:00");
    if (days.has(dayKey(subDays(date, 1)))) continue;
    let length = 1;
    while (days.has(dayKey(addDays(date, length)))) length++;
    earned += Math.floor(length / rewardInterval);
  }
  return {
    earned,
    available: Math.max(0, earned - claimed),
    progress: currentStreak(days, now) % rewardInterval,
  };
}

export function islandCalendar(days: ReadonlySet<string>, now: Date) {
  const today = dayKey(now);
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });
  const weeklyDays = eachDayOfInterval({ start: weekStart, end: now }).filter((date) =>
    days.has(dayKey(date)),
  ).length;

  // 热力图和最长旅程仅看今年，当前连续天数和岛龄保留跨年历史。
  let run = 0;
  let longestStreak = 0;
  let exploredDays = 0;
  const heatmapData = eachDayOfInterval({ start: startOfYear(now), end: endOfYear(now) }).map((day) => {
    const date = dayKey(day);
    const checked = days.has(date);
    if (checked) exploredDays++;
    run = checked ? run + 1 : 0;
    longestStreak = Math.max(longestStreak, run);
    return { date, checked };
  });

  return {
    today,
    todayCheckin: days.has(today),
    streak: currentStreak(days, now),
    weeklyDays,
    exploredDays,
    longestStreak,
    heatmapData,
  };
}
