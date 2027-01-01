import { z } from "zod";
export const binding = z.object({
  planId: z.string().min(1).max(100).optional(),
  todoId: z.string().min(1).max(100).optional(),
  subject: z.string().trim().max(60).optional(),
});
export const sessionSchema = binding.extend({
  owner: z.string().optional(),
  sessionId: z.string().regex(/^focus-[a-zA-Z0-9-]{1,94}$/),
  durationMinutes: z.number().int().min(1).max(720),
  endedAt: z.number().int().positive().optional(),
});
export type SessionInput = z.infer<typeof sessionSchema>;
export type Item = { id: string; title: string };
const minutes = z.number().int().min(1).max(180);
export const clockSchema = binding.extend({
  deadline: z.number().positive().optional(),
  sharedMinutes: minutes.optional(),
  immersiveStart: z.boolean().optional(),
  focus: minutes,
  short: minutes,
  long: minutes,
  up: z.boolean(),
  auto: z.boolean(),
  rest: z.boolean(),
  round: z.number().int().min(1),
  spent: z.number().nonnegative(),
  offset: z.number().nonnegative().default(0),
  since: z.number().nonnegative(),
  sessionId: z.string(),
  awake: z.boolean(),
  alerts: z.boolean(),
  warn: z.boolean(),
});
export type Clock = z.infer<typeof clockSchema>;
export const defaults: Clock = {
  focus: 25,
  short: 5,
  long: 15,
  up: false,
  auto: false,
  rest: false,
  round: 1,
  offset: 0,
  spent: 0,
  since: 0,
  sessionId: "",
  awake: false,
  alerts: false,
  warn: false,
};
export function limit(c: Clock) {
  return (c.rest ? (c.round % 4 === 0 ? c.long : c.short) : c.up ? 720 : (c.sharedMinutes ?? c.focus)) * 60000;
}
export function elapsed(c: Clock, now: number) {
  return Math.min(limit(c), c.spent + (c.since ? Math.max(0, now - c.since) : 0));
}
// 共学中途加入时，倒计时起点不等同于用户实际学习的时长。
export function earnedMinutes(c: Clock, spent: number) {
  return c.rest ? 0 : Math.max(0, Math.floor((spent - c.offset) / 60000));
}
// 共学的暂停只影响个人有效时长，房间截止时间不变。
export function resumeShared(c: Clock, now: number): Clock {
  if (!c.deadline || c.since) return c;
  const position = Math.max(c.spent, Math.min(limit(c), limit(c) - (c.deadline - now)));
  return { ...c, since: now, spent: position, offset: c.offset + position - c.spent };
}
export function advance(c: Clock, now: number, nextId: string) {
  const play = c.auto && !c.up;
  return {
    ...c,
    deadline: undefined,
    sharedMinutes: undefined,
    rest: !c.rest && !c.up,
    round: c.round + Number(c.rest || c.up),
    since: play ? now : 0,
    spent: 0,
    offset: 0,
    sessionId: play ? nextId : "",
  };
}
export function restoreClock(value: unknown): Clock {
  const result = clockSchema.safeParse(value);
  if (result.success) return result.data;
  if (!value || typeof value !== "object" || !("remaining" in value)) return defaults;
  const old = value as Record<string, number | string | boolean>;
  const rest = old.mode === "break";
  const duration = Number(rest ? old.breakMinutes : old.focusMinutes) * 60000;
  const converted = clockSchema.safeParse({
    ...defaults,
    rest,
    focus: old.focusMinutes,
    short: old.breakMinutes,
    round: old.round,
    sessionId: old.sessionId,
    spent: old.isRunning ? 0 : Math.max(0, duration - Number(old.remaining) * 1000),
    since: old.isRunning ? Number(old.expiresAt) - duration : 0,
  });
  return converted.success ? converted.data : defaults;
}
export function studyLevel(minutes: number, tasks: number) {
  return minutes >= 90 || tasks >= 4
    ? 4
    : minutes >= 45 || tasks >= 2
      ? 3
      : minutes >= 15 || tasks >= 1
        ? 2
        : 1;
}
