// 仅供本机独立测试库运行，全程使用模拟服务和临时账号。
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { encryptSecret } from "../src/lib/crypto.ts";
import { prisma } from "../src/lib/prisma.ts";
const origin = process.argv[2];
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(new URL(process.env.DATABASE_URL).hostname, "127.0.0.1");
const calls = [];
const server = createServer(async (req, res) => {
  let raw = "";
  for await (const part of req) raw += part;
  const data = JSON.parse(raw);
  calls.push(data);
  if (data.model === "primary") {
    res.writeHead(503, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: { message: "busy" } }));
  }
  if (!data.stream) {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "[]" } }] }));
  }
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const chunk = {
    id: "demo",
    created: 1,
    model: "backup",
    choices: [{ index: 0, delta: { role: "assistant", content: "模拟回答" }, finish_reason: "stop" }],
  };
  res.end("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const reg = await fetch(origin + "/api/auth/sign-up/email", {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: "测试助手",
      email: randomUUID() + "@example.com",
      password: randomUUID(),
    }),
  });
  assert.equal(reg.status, 200);
  const { user } = await reg.json();
  headers.Cookie = reg.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  await prisma.userApiConfig.create({
    data: {
      userId: user.id,
      baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
      model: "primary,backup",
      apiKeyCipher: encryptSecret("local-test"),
      keyHint: "test",
    },
  });
  const c = await prisma.conversation.create({ data: { userId: user.id } });
  for (const [assistant, role] of [
    ["auto", "planner"],
    ["tutor", "tutor"],
  ]) {
    const response = await fetch(origin + "/api/ai", {
      method: "POST",
      headers,
      body: JSON.stringify({
        conversationId: c.id,
        assistant,
        messages: [{ role: "user", content: "制定计划" }],
      }),
    });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    assert.equal(response.headers.get("X-Assistant"), role);
    assert.match(body, /模拟回答/);
    const streamCalls = calls.filter((x) => x.stream);
    assert.deepEqual(
      streamCalls.slice(-2).map((x) => x.model),
      ["primary", "backup"],
    );
    const last = streamCalls.at(-1);
    assert.equal(
      last.tools.some((x) => x.function.name === "createPlan"),
      role === "planner",
    );
    if (role === "tutor") assert.ok(last.messages.some((m) => m.content === "模拟回答"));
  }
  console.log("通过助手自动与手动选择、工具隔离、历史回填和模型降级验证。");
} finally {
  server.close();
  await prisma.$disconnect();
}
