"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { SCENE_COPY, DEFAULT_SCENE, SCENE_STORAGE_KEY, asSceneType, type SceneCopy, type SceneType } from "@/lib/scene-meta";
export { SCENE_COPY, DEFAULT_SCENE, SCENE_STORAGE_KEY, asSceneType, getSceneCopy, type SceneCopy, type SceneType } from "@/lib/scene-meta";

interface SceneContextValue {
  scene: SceneType;
  setScene: (scene: SceneType) => void;
  copy: SceneCopy;
  motion: boolean;
  toggleMotion: () => void;
}

const SceneContext = createContext<SceneContextValue | undefined>(undefined);
const eventName = "summer-checkin:season";

function readScene() {
  return asSceneType(document.documentElement.dataset.scene);
}

function setScene(next: SceneType) {
  document.documentElement.dataset.scene = next;
  try { localStorage.setItem(SCENE_STORAGE_KEY, next); } catch { /* 无痕模式仍可切换 */ }
  window.dispatchEvent(new Event(eventName));
}

function subscribe(notify: () => void) {
  function sync() {
    try {
      document.documentElement.dataset.scene = asSceneType(localStorage.getItem(SCENE_STORAGE_KEY));
    } catch { /* 当前标签页保留原场景 */ }
    notify();
  }
  function onStorage(event: StorageEvent) {
    if (event.key === SCENE_STORAGE_KEY || event.key === null) sync();
  }
  sync();
  window.addEventListener(eventName, notify);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(eventName, notify);
    window.removeEventListener("storage", onStorage);
  };
}

const motionKey = "summer-checkin-motion";
function motionEnabled() {
  const preference = document.documentElement.dataset.motion;
  return preference ? preference === "on" : !matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function toggleMotion() {
  const value = motionEnabled() ? "off" : "on";
  document.documentElement.dataset.motion = value;
  try { localStorage.setItem(motionKey, value); } catch { /* 仅保留本次选择 */ }
  window.dispatchEvent(new Event("season-motion"));
}
function subscribeMotion(notify: () => void) {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  function sync() {
    try { document.documentElement.dataset.motion = localStorage.getItem(motionKey) ?? ""; } catch { /* 使用系统设置 */ }
    notify();
  }
  sync();
  media.addEventListener("change", notify);
  window.addEventListener("season-motion", notify);
  window.addEventListener("storage", sync);
  return () => {
    media.removeEventListener("change", notify);
    window.removeEventListener("season-motion", notify);
    window.removeEventListener("storage", sync);
  };
}

export function SceneProvider({ children }: { children: ReactNode }) {
  const scene = useSyncExternalStore(subscribe, readScene, () => DEFAULT_SCENE);
  const motion = useSyncExternalStore(subscribeMotion, motionEnabled, () => false);
  return <SceneContext.Provider value={{ scene, setScene, motion, toggleMotion, copy: SCENE_COPY[scene] }}>{children}</SceneContext.Provider>;
}

export function useScene() {
  const ctx = useContext(SceneContext);
  if (!ctx) throw new Error("useScene must be used within a SceneProvider");
  return ctx;
}

export function useSceneCopy() {
  return useScene().copy;
}
