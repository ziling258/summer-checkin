import { SCENE_COPY, type SceneType } from "@/lib/scene-meta";
export { SCENE_COPY, type SceneCopy, type SceneType } from "@/lib/scene-meta";

function palette(id: SceneType, chart: [string, string, string, string]) {
  const { labelLong, primary, primaryFg } = SCENE_COPY[id];
  return { label: labelLong, primary, primaryFg, chart: [primary, ...chart] as const };
}

export const SCENE_THEMES = {
  spring: palette("spring", ["#d9adaf", "#ebc496", "#b1cfa7", "#bdafdb"]),
  summer: palette("summer", ["#7ec7b2", "#c8dfbb", "#ace3ed", "#e8cd91"]),
  autumn: palette("autumn", ["#e59068", "#efb67b", "#d8b7a2", "#f6cc95"]),
  winter: palette("winter", ["#96b6de", "#c7d7f2", "#d6d1ee", "#96cbd1"]),
} satisfies Record<SceneType, ReturnType<typeof palette>>;
export type SceneThemeMeta = ReturnType<typeof palette>;
