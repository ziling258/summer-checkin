// 只对本机的独立测试库运行，会创建两个临时账号及学习记录。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const target = process.argv[2];
assert.match(
  target ?? "",
  /^http:\/\/127\.0\.0\.1:\d+$/,
  "请提供本地测试站点，例如 http://127.0.0.1:3000",
);
async function createAccount() {
  const response = await fetch(target + "/api/auth/sign-up/email", {
    method: "POST",
    redirect: "error",
    headers: { Origin: target, "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "接口测试",
      email: randomUUID() + "@example.com",
      password: randomUUID(),
    }),
  });
  assert.equal(response.ok, true, "测试账号注册失败，状态码 " + response.status);
  const cookie = response.headers
    .getSetCookie()
    .map((row) => row.split(";")[0])
    .join("; ");
  assert.ok(cookie);
  const { user } = await response.json();
  const request = (route, data, method = data ? "POST" : "GET") =>
    fetch(target + route, {
      method,
      headers: { Origin: target, Cookie: cookie, "Content-Type": "application/json" },
      redirect: "error",
      body: JSON.stringify(data),
    });
  return { id: user.id, request };
}
const a = await createAccount();
const b = await createAccount();
const todoResponse = await a.request("/api/todos", { title: "学习数据结构" });
assert.equal(todoResponse.status, 201);
const { todo } = await todoResponse.json();
const route = "/api/focus/sessions";
const record = {
  sessionId: "focus-" + randomUUID(),
  durationMinutes: 37,
  subject: "高数",
  todoId: todo.id,
};
assert.equal((await b.request(route, record)).status, 400);
assert.equal((await b.request(route, { ...record, owner: a.id })).status, 403);
assert.equal((await a.request(route, { ...record, durationMinutes: 721 })).status, 400);
assert.equal((await a.request(route, { ...record, endedAt: Date.now() + 120000 })).status, 400);
const writes = await Promise.all(
  Array.from({ length: 4 }, async () => {
    const res = await a.request(route, record);
    assert.equal(res.status, 200);
    return (await res.json()).duplicate;
  }),
);
assert.deepEqual(writes.sort(), [false, true, true, true]);
const data = await (await a.request("/api/study/export")).json();
assert.equal(data.focus.length, 1);
assert.equal(data.focus[0].todo.title, todo.title);
assert.equal(data.focus[0].totalMinutes, 37);
assert.equal((await (await b.request("/api/study/export")).json()).focus.length, 0);
assert.match(await (await a.request("/api/study/export?format=csv")).text(), /高数/);
assert.equal((await a.request("/api/room/style", { wallpaper: "javascript:bad" }, "PUT")).status, 400);
assert.equal(
  (await a.request("/api/ai", { messages: [{ role: "user", content: "test" }] })).status,
  428,
);
console.log("通过账号隔离、并发去重、数据导出、无效输入及未配置 AI 的接口测试。");
