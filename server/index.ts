import { createHash } from "node:crypto";
import { isRoom } from "../src/lib/study-rooms";
// ============================================================
// WebSocket sidecar 入口（方案 B：独立进程，监听 3001）
// 职责：实时聊天（单房间全局流）+ @AI 流式回复
// 启动：tsx server/index.ts
// ============================================================

import "./env";
import { createServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { config } from "./config";
import { authenticate, type AuthUser } from "./auth";
import { prisma } from "./db";
import {
  addConnection,
  removeConnection,
  refreshPresence,
  startTogether,
  broadcast,
  allConnections,
  type Connection,
} from "./room";
import { toDTO, type AiRole, type ClientMessage, type ReplyToDTO } from "./protocol";
import { handleAI } from "./ai";

// ---- HTTP 服务（仅用于健康检查 + WS 升级） ----
const server = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok");
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ noServer: true });

// ---- 升级阶段鉴权（在握手前拒绝未登录连接） ----
server.on("upgrade", (req, socket, head) => {
  console.log(`[ws] upgrade: path=${req.url} cookie=${req.headers.cookie ? "有" : "无"}`);
  authenticate(req.headers.cookie)
    .then((user) => {
      if (!user) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        setupConnection(ws, user);
      });
    })
    .catch((err) => {
      console.error("[ws] upgrade 异常:", err);
      socket.destroy();
    });
});

function setupConnection(ws: WebSocket, user: NonNullable<AuthUser>) {
  const conn: Connection = {
    ws,
    room: "大厅",
    focusing: false,
    userId: user.id,
    userName: user.name ?? "匿名",
    image: user.image ?? null,
    isAlive: true,
  };
  addConnection(conn);
  // 通知所有在线连接：在线人数变化
  refreshPresence(conn.room);

  ws.send(
    JSON.stringify({
      type: "ready",
      user: { id: user.id, name: user.name, image: user.image ?? null },
    }),
  );

  ws.on("pong", () => {
    conn.isAlive = true;
  });

  ws.on("message", (data) => {
    void handleRawMessage(conn, data);
  });

  ws.on("close", () => {
    removeConnection(conn);
    refreshPresence(conn.room);
  });

  ws.on("error", () => {
    /* 忽略，交给 close 处理 */
  });
}

// ---- 消息分发 ----
async function handleRawMessage(conn: Connection, data: WebSocket.RawData) {
  let msg: ClientMessage;
  try {
    msg = JSON.parse(rawDataToString(data)) as ClientMessage;
  } catch {
    sendError(conn, "invalid_json", "消息格式错误");
    return;
  }

  if (!msg || typeof msg !== "object") return;
  switch (msg.type) {
    case "join": {
      if (!isRoom(msg.room) || !checkRateLimit(conn)) return;
      const old = conn.room;
      conn.room = msg.room;
      if (old !== conn.room) refreshPresence(old);
      refreshPresence(conn.room);
      break;
    }
    case "focus":
      if (typeof msg.active === "boolean" && msg.active !== conn.focusing && checkRateLimit(conn)) {
        conn.focusing = msg.active;
        refreshPresence(conn.room);
      }
      break;
    case "together":
      if (checkRateLimit(conn)) {
        startTogether(conn.room);
        refreshPresence(conn.room);
      }
      break;
    case "ping":
      conn.ws.send(JSON.stringify({ type: "pong" }));
      break;
    case "message":
      await handleUserMessage(conn, msg);
      break;
    default:
      sendError(conn, "unknown_type", "未知消息类型");
  }
}

async function handleUserMessage(
  conn: Connection,
  msg: { clientId: string; content: string; replyToId?: string | null },
) {
  const room = conn.room;
  if (
    typeof msg.content !== "string" ||
    typeof msg.clientId !== "string" ||
    (msg.replyToId != null && typeof msg.replyToId !== "string")
  )
    return;
  const content = msg.content.trim();
  if (!content) return;
  if (content.length > config.maxMessageLength) {
    sendError(conn, "too_long", "消息过长");
    return;
  }
  if (!checkRateLimit(conn)) {
    sendError(conn, "rate_limited", "发送太频繁，稍后再试");
    return;
  }
  // 引用回复：解析被引用消息快照（消息不存在则拒绝）
  let replyTo: ReplyToDTO | null = null;
  if (msg.replyToId) {
    const target = await prisma.chatMessage.findUnique({
      where: { id: msg.replyToId, room },
      include: { user: { select: { name: true } } },
    });
    if (!target) {
      sendError(conn, "reply_not_found", "回复的消息不存在");
      return;
    }
    replyTo = {
      id: target.id,
      userId: target.userId,
      userName: target.user?.name ?? "用户",
      content: target.content,
    };
  }

  // 主键保证跨连接、跨进程只落库并触发一次 AI。
  if (!msg.clientId.trim() || msg.clientId.length > 180) return sendError(conn, "invalid", "无效消息编号");
  const id = "msg-" + createHash("sha256").update(JSON.stringify([conn.userId, msg.clientId])).digest("hex");
  const data = { id, room, userId: conn.userId, role: "user", content, replyToId: msg.replyToId ?? null };
  const { count } = await prisma.chatMessage.createMany({ data, skipDuplicates: true });
  const saved = await prisma.chatMessage.findUniqueOrThrow({ where: { id } });
  if (!count) {
    if (saved.room !== room || saved.content !== content || saved.replyToId !== data.replyToId)
      return sendError(conn, "conflict", "消息编号已用于其他内容");
    conn.ws.send(JSON.stringify({ type: "message", message: toDTO(saved, conn.userName, conn.image, replyTo) }));
    return;
  }
  // 用数据库里的最新昵称/头像（用户可能中途换了头像，conn 里是连接时的旧值）
  const sender = await prisma.user.findUnique({
    where: { id: conn.userId },
    select: { name: true, image: true },
  });
  const userName = sender?.name ?? conn.userName;
  const image = sender?.image ?? conn.image;
  conn.userName = userName;
  conn.image = image;

  console.log(
    `[ws][消息] ${new Date().toLocaleTimeString("zh-CN", { hour12: false })} ${userName}: ${content.length > 100 ? content.slice(0, 100) + "…" : content}${replyTo ? " (引用回复)" : ""}`,
  );

  broadcast({ type: "message", message: toDTO(saved, userName, image, replyTo) }, room);

  // @AI 触发（传 userId，聊天室按用户记账 + 每日限额）；一条消息可同时 @温柔宝 + @嘴欠宝，各自流式
  for (const ai of extractAIPrompts(content)) {
    void handleAI(ai.prompt, conn.userId ?? undefined, ai.aiRole, replyTo, userName, room);
  }
}

function sendError(conn: Connection, code: string, reason: string) {
  conn.ws.send(JSON.stringify({ type: "error", code, reason }));
}

const windows = new Map<string, { until: number; count: number }>();
setInterval(() => {
  for (const [id, entry] of windows) if (entry.until <= Date.now()) windows.delete(id);
}, 60000).unref();

function checkRateLimit(conn: Connection): boolean {
  const now = Date.now();
  let entry = windows.get(conn.userId);
  if (!entry || now >= entry.until) {
    entry = { until: now + config.rateLimit.windowMs, count: 0 };
    windows.set(conn.userId, entry);
  }
  return ++entry.count <= config.rateLimit.max;
}

function extractAIPrompts(content: string): { prompt: string; aiRole: AiRole }[] {
  // @温柔宝 → 温柔宝；@雨宝 / @嘴欠宝 / @AI → 嘴欠宝；/ai 是命令式，仍要求开头（避免命中 /api 之类）
  const results: { prompt: string; aiRole: AiRole }[] = [];
  const re = /@温柔宝|@嘴欠宝|@雨宝|@AI|^\s*\/ai(?=\s|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const aiRole: AiRole = m[0].toLowerCase().includes("温柔") ? "gentle" : "snarky";
    // 优先取提及之后的文字作为提问
    const after = content
      .slice(m.index + m[0].length)
      .replace(/^\s+/, "")
      .trim();
    const prompt = after || content.slice(0, m.index).trim() || null;
    if (prompt) results.push({ prompt, aiRole });
    if (m[0].length === 0) re.lastIndex++; // 防死循环
  }
  // 同角色只触发一次（一条消息 @ 同一个人两次不重复回复）
  return results.filter((r, i, arr) => arr.findIndex((x) => x.aiRole === r.aiRole) === i);
}

function rawDataToString(data: WebSocket.RawData): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  return new TextDecoder().decode(data as ArrayBuffer);
}

// ---- 心跳：清理死连接 ----
const heartbeat = setInterval(() => {
  for (const c of allConnections()) {
    if (!c.isAlive) {
      c.ws.terminate();
      continue;
    }
    c.isAlive = false;
    c.ws.ping();
  }
}, config.heartbeatIntervalMs);

// ---- 优雅关闭 ----
function shutdown() {
  console.log("[ws] 优雅关闭中…");
  clearInterval(heartbeat);
  for (const c of allConnections()) {
    c.ws.close(1001, "Server shutting down");
  }
  server.close(() => {
    void prisma.$disconnect().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

server.listen(config.port, config.host, () => {
  console.log(`[ws] WebSocket 服务已启动 :${config.port}`);
});
