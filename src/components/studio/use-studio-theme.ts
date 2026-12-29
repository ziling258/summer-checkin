"use client";

import { type CSSProperties } from "react";
import { useScene } from "@/context/scene-context";
import { isSeason, type SceneType } from "@/lib/scene-meta";

const pure = {
  "dark-pure": ["dark", "暗色"],
  "light-pure": ["light", "亮色"],
  "khaki-pure": ["khaki", "卡其"],
  "matcha-pure": ["light", "抹茶"],
} as const;
type Pure = keyof typeof pure;
export type StudioPreset = SceneType | Pure;
export type StudioTheme = "dark" | "light" | "khaki";
export type StudioBgType = "image" | "video" | "none";

export function useStudioTheme() {
  const { style, update, setScene } = useScene();
  const preset = (style.paper + "-pure") as Pure;
  const theme = pure[preset][0];
  const { opacity, scenery: hasBg } = style;
  function setPreset(next: StudioPreset) {
    if (isSeason(next)) {
      setScene(next);
      update({ scenery: true });
    } else update({ paper: next.split("-")[0] as typeof style.paper });
  }
  function setOpacity(value: number) {
    update({ opacity: Math.max(15, Math.min(70, Math.round(value))) });
  }

  const rootStyle = {
    "--studio-theme": theme,
    "--studio-opacity-raw": String(opacity),
    "--studio-surface-alpha": hasBg ? 1 - opacity / 100 : 1,
    "--studio-header-alpha": hasBg ? 1 - (opacity - 15) / 100 : 1,
    ...(hasBg ? { backgroundColor: "transparent" } : {}),
  } as CSSProperties;
  return {
    preset,
    setPreset,
    theme,
    opacity,
    setOpacity,
    rootStyle,
    hasBg,
    canAdjustOpacity: hasBg,
    opacityMin: 15,
    opacityMax: 70,
    opacityLabel: "风景浓度",
  };
}
