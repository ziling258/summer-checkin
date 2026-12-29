import { z } from "zod";
import { SEASONS } from "./scene-meta";
import { trackNames } from "./room-media";
export const roomCommand = z.object({
  scene: z.enum(SEASONS).optional(),
  mix: z.partialRecord(z.enum(trackNames), z.number().int().min(0).max(100)).optional(),
  minutes: z.number().int().min(1).max(180).optional(),
  subject: z.string().trim().max(60).optional(),
  todoId: z.string().min(1).max(100).optional(),
  planId: z.string().min(1).max(100).optional(),
  start: z.boolean().optional(),
  checkin: z.boolean().optional(),
  until: z.number().positive().optional(),
});
export type RoomCommand = z.infer<typeof roomCommand>;
export function sendClock(owner: string, cmd: RoomCommand) {
  sessionStorage.setItem("room:action:" + owner, JSON.stringify(cmd));
  window.dispatchEvent(new Event("room:action"));
}
