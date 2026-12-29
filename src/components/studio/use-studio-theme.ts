"use client";

import { useState, useSyncExternalStore, type CSSProperties } from "react";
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

const key = "studio-theme:v2";
function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}
function getSnapshot() {
  try { return localStorage.getItem(key); } catch { return null; }
}
function parse(raw: string | null): { preset: Pure | null; opacity: number } {
  try {
    const obj = JSON.parse(raw ?? "{}");
    return {
      preset: Object.hasOwn(pure, obj.preset) ? obj.preset : null,
      opacity: Number.isFinite(obj.opacity) ? Math.min(70, Math.max(15, obj.opacity)) : 40,
    };
  } catch { return { preset: null, opacity: 40 }; }
}

export function useStudioTheme() {
  const { scene, setScene } = useScene();
  const saved = useSyncExternalStore(subscribe, getSnapshot, () => null);
  const [override, setOverride] = useState<ReturnType<typeof parse> | null>(null);
  const state = override ?? parse(saved);
  const preset = state.preset ?? scene;
  const hasBg = isSeason(preset);
  const theme = hasBg ? "dark" : pure[preset][0];
  const opacity = state.opacity;

  function update(value: typeof state) {
    setOverride(value);
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 当前页面仍然生效 */ }
  }
  function setPreset(next: StudioPreset) {
    if (isSeason(next)) setScene(next);
    update({ ...state, preset: isSeason(next) ? null : next });
  }
  function setOpacity(value: number) {
    update({ ...state, opacity: Math.max(15, Math.min(70, Math.round(value))) });
  }

  // 场景模式直接露出全局互动背景，纯色模式继续保留独立的阅读配色。
  const rootStyle = {
    "--studio-theme": theme,
    "--studio-opacity-raw": String(opacity),
    "--studio-surface-alpha": hasBg ? 1 - opacity / 100 : 1,
    "--studio-header-alpha": hasBg ? 1 - (opacity - 15) / 100 : 1,
    ...(hasBg ? { backgroundColor: "transparent" } : {}),
  } as CSSProperties;
  return {
    preset, setPreset, theme, opacity, setOpacity, rootStyle, hasBg,
    canAdjustOpacity: hasBg, opacityMin: 15, opacityMax: 70, opacityLabel: "风景浓度",
  };
}
