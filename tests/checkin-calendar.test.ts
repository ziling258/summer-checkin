import assert from "node:assert/strict";
import test from "node:test";
import { subDays } from "date-fns";
import { checkinDays, currentStreak, dayKey, islandCalendar } from "../src/lib/checkin-calendar";

function calendar(now: Date, ...dates: Date[]) {
  const days = checkinDays(dates.map((checkinDate) => ({ checkinDate })), now);
  return { ...islandCalendar(days, now), days };
}

test("新用户没有足迹，闰年热力图包含 2 月 29 日", () => {
  const stats = calendar(new Date(2024, 1, 29));
  assert.equal(stats.heatmapData.length, 366);
  assert.equal(stats.heatmapData[59].date, "2024-02-29");
  assert.equal(stats.streak, 0);
  assert.equal(stats.longestStreak, 0);
  assert.equal(stats.todayCheckin, false);
});

test("同日多次任务只计一天，午夜前后分属两天，跨年连续不清零", () => {
  const now = new Date(2026, 0, 1, 9);
  const stats = calendar(now, now, new Date(2025, 11, 31, 23, 59), new Date(2026, 0, 1, 0, 1));
  assert.equal(stats.streak, 2);
  assert.equal(stats.days.size, 2);
  assert.equal(stats.weeklyDays, 2);
  assert.equal(stats.exploredDays, 1);
  assert.equal(stats.longestStreak, 1);
  assert.deepEqual(stats.heatmapData[0], { date: "2026-01-01", checked: true });
  assert.equal(stats.todayCheckin, true);
});

test("周一尚未签到时保留昨天的连续天数，本周从零开始", () => {
  const stats = calendar(new Date(2026, 0, 5), new Date(2026, 0, 3), new Date(2026, 0, 4));
  assert.equal(stats.streak, 2);
  assert.equal(stats.weeklyDays, 0);
  assert.equal(stats.todayCheckin, false);
});

test("整天缺席中断连续记录，忽略未来日期并保留今年最长旅程", () => {
  const stats = calendar(new Date(2026, 0, 4), new Date(2026, 0, 1), new Date(2026, 0, 2), new Date(2026, 0, 5));
  assert.equal(stats.streak, 0);
  assert.equal(stats.longestStreak, 2);
  assert.equal(stats.exploredDays, 2);
  assert.equal(stats.weeklyDays, 2);
  assert.equal(stats.days.size, 2);
});

test("连续打卡超过一年不被截断", () => {
  const now = new Date(2026, 0, 1);
  const days = new Set(Array.from({ length: 400 }, (_, i) => dayKey(subDays(now, i))));
  assert.equal(currentStreak(days, now), 400);
});

test("跨夏令时切换按自然日回退", () => {
  const now = new Date(2026, 2, 9, 0, 15);
  assert.equal(currentStreak(new Set(["2026-03-09", "2026-03-08"]), now), 2);
});
