import { z } from "zod";
import { SEASONS } from "./scene-meta";

export const remoteImage = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  });
export const roomSchema = z.object({
  scene: z.enum(SEASONS),
  motion: z.boolean().nullable(),
  wallpaper: z.union([z.literal(""), z.literal("local"), remoteImage]),
  brightness: z.number().int().min(35).max(140),
  blur: z.number().int().min(0).max(24),
  shade: z.number().int().min(0).max(100),
  dusk: z.boolean(),
  paper: z.enum(["dark", "light", "khaki", "matcha"]),
  scenery: z.boolean(),
  opacity: z.number().int().min(15).max(70),
});
export type RoomStyle = z.infer<typeof roomSchema>;
export const initialStyle: RoomStyle = {
  scene: "spring",
  motion: null,
  wallpaper: "",
  brightness: 100,
  blur: 0,
  shade: 50,
  dusk: false,
  paper: "dark",
  scenery: true,
  opacity: 40,
};
