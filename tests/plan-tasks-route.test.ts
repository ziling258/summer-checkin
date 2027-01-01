import { test } from "node:test";
import assert from "node:assert/strict";
import { splittingActive } from "../src/lib/plan-progress";
import { defaults, advance, resumeShared, earnedMinutes, elapsed } from "../src/lib/study-clock";
import { buildHistory, selectAssistant, routeTools } from "../src/lib/assistant-context";
test("拆分标记两分钟后失效", () => {
  assert.equal(splittingActive(null), false);
  assert.equal(splittingActive(new Date(1), 120000), true);
  assert.equal(splittingActive(new Date(1), 120001), false);
});
test("暂停后恢复共学不延长截止时间或覆盖个人时长", () => {
  const c = { ...defaults, focus: 45, sharedMinutes: 10, deadline: 660000, spent: 60000 };
  const resumed = resumeShared(c, 420000);
  assert.equal(earnedMinutes(resumed, elapsed(resumed, 660000)), 5);
  assert.equal(earnedMinutes(resumeShared(c, 700000), 600000), 1);
  const next = advance(resumed, 660000, "rest");
  assert.equal(next.focus, 45);
  assert.equal(next.deadline, undefined);
});
test("自动路由、手动优先、只读导师和工作室隔离", () => {
  assert.equal(selectAssistant("auto", "请制定计划").role, "planner");
  assert.equal(selectAssistant("auto", "开始专注").role, "focus");
  assert.equal(selectAssistant("tutor", "创建计划").role, "tutor");
  const tools = { createPlan: 1, searchKnowledgeBase: 2, updateDocument: 3 };
  assert.deepEqual(routeTools(tools, "tutor", false), { searchKnowledgeBase: 2 });
  assert.equal("createPlan" in routeTools(tools, "general", true), false);
});
test("长对话保留旧目标和最新请求", () => {
  const turns = Array.from({ length: 36 }, (_, i) => ({
    role: "user" as const,
    content: i ? "十分普通的消息" : "目标是期末考试",
  }));
  const recent = buildHistory(turns, { role: "user", content: "继续" });
  assert.match(recent[0].content, /期末考试/);
  assert.equal(recent.at(-1)?.content, "继续");
  assert.ok(recent.length <= 22);
});
