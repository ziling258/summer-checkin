export const rooms = ["大厅", "备考", "阅读", "编程"] as const;
export type Room = (typeof rooms)[number];
export type Presence = {
  type: "presence";
  online: number;
  room: Room;
  until: number;
  members: { name: string; focusing: boolean }[];
};
export function isRoom(value: unknown): value is Room {
  return rooms.some((room) => value === room);
}
