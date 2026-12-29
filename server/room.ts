import type { Room, Presence } from "../src/lib/study-rooms";
// 内存连接管理（单实例起步，多实例再换 Redis/Postgres NOTIFY）
// 主题房间和同步计时以当前进程为准。

import type { WebSocket } from "ws";

export interface Connection {
  ws: WebSocket;
  room: Room;
  focusing: boolean;
  userId: string;
  userName: string;
  image: string | null;
  isAlive: boolean;
  // 限流
  windowStart: number;
  messageCount: number;
  // 幂等去重（记录最近处理过的 clientId）
  seenClientIds: Set<string>;
}

const connections = new Set<Connection>();

export function addConnection(c: Connection) {
  connections.add(c);
}

export function removeConnection(c: Connection) {
  connections.delete(c);
}

// 仅通知同房间成员
export function broadcast(message: unknown, room: Room) {
  const data = JSON.stringify(message);
  for (const c of connections) {
    if (c.room === room && c.ws.readyState === c.ws.OPEN) c.ws.send(data);
  }
}

export function allConnections() {
  return connections;
}

const ends = new Map<Room, number>();
export function startTogether(room: Room) {
  if ((ends.get(room) ?? 0) > Date.now()) return;
  ends.set(room, Date.now() + 25 * 60000);
  setTimeout(() => refreshPresence(room), 25 * 60000 + 50).unref();
}
export function refreshPresence(room: Room) {
  const members = new Map<string, Presence["members"][number]>();
  for (const c of connections) {
    if (c.room === room)
      members.set(c.userId, {
        name: c.userName,
        focusing: c.focusing || !!members.get(c.userId)?.focusing,
      });
  }
  const until = ends.get(room) ?? 0;
  const msg: Presence = {
    type: "presence",
    room,
    online: members.size,
    members: [...members.values()],
    until: until > Date.now() ? until : 0,
  };
  broadcast(msg, room);
}
