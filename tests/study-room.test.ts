import test from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  defaults,
  elapsed,
  earnedMinutes,
  limit,
  restoreClock,
  sessionSchema,
  studyLevel,
} from "../src/lib/study-clock";
import { bestStreak, streakRewards } from "../src/lib/checkin-calendar";
import { remoteImage, initialStyle, roomSchema } from "../src/lib/room-style";
import { playerUrl, safeMix } from "../src/lib/room-media";
import { roomCommand } from "../src/lib/room-command";
import { csvField } from "../src/lib/study-export";
import { reviewCards } from "../src/lib/review-cards";
import { encryptSecret, decryptSecret } from "../src/lib/crypto";

test("结算只接受一至七百二十个完整分钟和有效会话号", () => {
  const valid = (durationMinutes: unknown, sessionId = "focus-session-1") =>
    sessionSchema.safeParse({ durationMinutes, sessionId }).success;
  for (const m of [1, 180, 720]) assert.ok(valid(m));
  for (const m of [0, 1.5, -1, 721, "25"]) assert.ok(!valid(m));
  assert.ok(!valid(25, "invalid"));
});
test("暂停后不再增长，恢复后只累计实际学习的完整分钟", () => {
  const clock = { ...defaults, since: 10000, spent: 50000 };
  const paused = { ...clock, since: 0, spent: elapsed(clock, 22000) };
  assert.equal(elapsed(paused, 99000), 62000);
  assert.equal(earnedMinutes(paused, paused.spent), 1);
  assert.equal(elapsed({ ...paused, since: 99000 }, 100000), 63000);
  assert.equal(elapsed(clock, Infinity), 25 * 60000);
});
test("共学中途加入扣除倒计时对齐的偏移量，休息不记入学习", () => {
  const joined = { ...defaults, offset: 30000, spent: 30000, focus: 12, since: 100 };
  assert.equal(earnedMinutes(joined, elapsed(joined, 59100)), 0);
  assert.equal(earnedMinutes(joined, limit(joined)), 11);
  const rest = advance(joined, 200, "focus-2");
  assert.equal(rest.offset, 0);
  assert.equal(earnedMinutes(rest, limit(rest)), 0);
});
test("每四轮长休息，自动连播到下一轮，正计时不会自动连播", () => {
  const fourth = { ...defaults, auto: true, round: 4 };
  const rest = advance(fourth, 5000, "focus-break");
  assert.equal(rest.since, 5000);
  assert.equal(limit(rest), 15 * 60000);
  assert.equal(limit(advance(defaults, 5000, "focus-break")), 5 * 60000);
  const next = advance(rest, 6000, "focus-next");
  assert.equal(next.round, 5);
  assert.equal(next.rest, false);
  assert.equal(next.sessionId, "focus-next");
  const up = { ...fourth, up: true };
  assert.equal(limit(up), 720 * 60000);
  assert.equal(advance(up, 6000, "focus-end").since, 0);
});
test("兼容旧计时状态，拒绝损坏的计时配置", () => {
  const old = restoreClock({
    remaining: 1200,
    focusMinutes: 25,
    breakMinutes: 5,
    round: 2,
    isRunning: false,
    sessionId: "focus-legacy",
  });
  assert.equal(old.spent, 300000);
  assert.equal(old.round, 2);
  assert.deepEqual(restoreClock({ ...defaults, focus: 181 }), defaults);
  assert.equal(restoreClock({ ...defaults, offset: undefined }).offset, 0);
});
test("热力图同时参考任务和专注，跨年成就不因中断而消失", () => {
  assert.deepEqual(
    [0, 15, 45, 90].map((m) => studyLevel(m, 0)),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    [0, 1, 2, 4].map((n) => studyLevel(0, n)),
    [1, 2, 3, 4],
  );
  assert.equal(bestStreak(new Set(["2026-12-31", "2027-01-02", "2027-01-01", "2027-01-09"])), 3);
  assert.equal(bestStreak(new Set()), 0);
});
test("外观只允许本地标记或无凭据的 HTTPS 图片地址", () => {
  for (const url of [
    "",
    "bad",
    "javascript:alert(0)",
    "https://me:pw@invalid.test/",
    "http://invalid.test",
  ])
    assert.equal(remoteImage.safeParse(url).success, false);
  for (const wallpaper of ["", "local", "https://example.org/image"])
    assert.ok(roomSchema.safeParse({ ...initialStyle, wallpaper }).success);
  assert.ok(!roomSchema.safeParse({ ...initialStyle, brightness: 141 }).success);
});
test("仅允许已知播放器，音轨与 AI 操作都限制输入范围", () => {
  assert.equal(
    playerUrl("https://youtu.be/abcdefghijk"),
    "https://www.youtube-nocookie.com/embed/abcdefghijk",
  );
  assert.ok(playerUrl("https://www.bilibili.com/video/BV1234567890/"));
  assert.ok(playerUrl("https://open.spotify.com/playlist/abc123"));
  assert.equal(playerUrl("https://youtu.be.example.org/abcdefghijk"), null);
  assert.equal(safeMix({ music: 120 }).music, 12);
  assert.equal(safeMix({ brown: 26 }).brown, 26);
  assert.ok(roomCommand.safeParse({ minutes: 180, mix: { rain: 0 } }).success);
  for (const cmd of [
    { minutes: 181 },
    { mix: { rain: 101 } },
    { mix: { unknown: 0 } },
    { scene: "other" },
  ])
    assert.ok(!roomCommand.safeParse(cmd).success);
});
test("自测卡保留出处并去重，导出转义双引号和公式前缀", () => {
  const cards = reviewCards("队列是一种先进先出的数据结构。队列是一个例子。");
  assert.equal(cards.length, 1);
  assert.equal(cards[0].answer, "队列");
  assert.ok(!cards[0].front.includes("队列"));
  assert.ok(cards[0].source.includes("先进先出"));
  assert.equal(csvField('a"b'), '"a""b"');
  assert.equal(csvField(" =1+2"), '"\' =1+2"');
});
test("用户 API Key 可用原配置读回，未配置根密钥时拒绝保存", () => {
  const before = process.env.BETTER_AUTH_SECRET;
  try {
    process.env.BETTER_AUTH_SECRET = "local-fixture-only";
    const token = "dummy-user-input";
    const sealed = encryptSecret(token);
    assert.ok(!sealed.includes(token));
    assert.equal(decryptSecret(sealed), token);
    delete process.env.BETTER_AUTH_SECRET;
    assert.throws(() => encryptSecret(token), /BETTER_AUTH_SECRET/);
  } finally {
    if (before === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = before;
  }
});

test("连续七天领奖，跨月累积，重复签到和补签都不会额外发卡", () => {
  const records = Array.from({ length: 14 }, (_, i) => ({
    id: "daily-" + i,
    checkinDate: new Date(2026, 11, 26 + i),
  }));
  const now = records.at(-1)!.checkinDate;
  assert.deepEqual(streakRewards(records, now, 0), { earned: 2, available: 2, progress: 0 });
  assert.deepEqual(streakRewards([...records, records[0]], now, 2), {
    earned: 2,
    available: 0,
    progress: 0,
  });
  assert.deepEqual(streakRewards(records.slice(0, 6), records[5].checkinDate, 0), {
    earned: 0,
    available: 0,
    progress: 6,
  });
  assert.deepEqual(streakRewards(records.slice(0, 7), records[6].checkinDate, 0), {
    earned: 1,
    available: 1,
    progress: 0,
  });
  records[7].id = "makeup-reward-test";
  assert.deepEqual(streakRewards(records, now, 1), { earned: 1, available: 0, progress: 6 });
  assert.deepEqual(streakRewards(records, new Date(2027, 0, 11), 0), {
    earned: 1,
    available: 1,
    progress: 0,
  });
});
