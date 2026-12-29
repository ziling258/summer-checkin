"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import {
  SCENE_COPY,
  DEFAULT_SCENE,
  SCENE_STORAGE_KEY,
  asSceneType,
  getSceneCopy,
  type SceneCopy,
  type SceneType,
} from "@/lib/scene-meta";

// 把纯数据 / 纯函数 / 类型一起 re-export，让既有客户端文件里
// `import { useSceneCopy, type SceneType, getSceneCopy } from "@/context/scene-context"`
// 的导入路径不用改，保持单点共享。
export type { SceneType, SceneCopy };
export { SCENE_COPY, DEFAULT_SCENE, SCENE_STORAGE_KEY, asSceneType, getSceneCopy };

interface SceneContextValue {
  scene: SceneType;
  setScene: (scene: SceneType) => void;
  /** 当前场景的所有 UI 文案（标题 / slogan / 按钮 / toast 等，直接按语义字段读） */
  copy: SceneCopy;
}

const SceneContext = createContext<SceneContextValue | undefined>(undefined);

const STORAGE_KEY = SCENE_STORAGE_KEY;

/** 把场景同步到 html[data-scene]，让 CSS 变量选择器生效 */
function applySceneToDOM(scene: SceneType) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.dataset.scene !== scene) {
    root.dataset.scene = scene;
  }
}

const SCENE_CHANGE_EVENT = "scene-changed";

/** localStorage 里的场景偏好是外部状态，订阅它而不是在 effect 里 setState */
function subscribeScene(onChange: () => void): () => void {
  window.addEventListener(SCENE_CHANGE_EVENT, onChange);
  // 多标签页同步：别的标签改了场景，这里也跟随
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SCENE_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getSceneSnapshot(): SceneType {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  return asSceneType(saved);
}

/** SSR 与首屏 hydration 都按默认场景渲染，避免水合不一致 */
const getServerSceneSnapshot = () => DEFAULT_SCENE;

export function SceneProvider({ children }: { children: ReactNode }) {
  const scene = useSyncExternalStore(subscribeScene, getSceneSnapshot, getServerSceneSnapshot);

  // data-scene 必须在提交后立刻写，才能在首屏就套上对应色板。
  // 这里改 DOM 属性而不 setState：CSS 变量由 [data-scene] 选择器直接生效，
  // React 不需要因此重渲染。
  useEffect(() => {
    applySceneToDOM(scene);
  }, [scene]);

  const setScene = useCallback((next: SceneType) => {
    window.localStorage.setItem(STORAGE_KEY, next);
    applySceneToDOM(next);
    // 通知 useSyncExternalStore 重新读快照（同标签页内 storage 事件不会触发）
    window.dispatchEvent(new Event(SCENE_CHANGE_EVENT));
  }, []);

  // 文案绑定：scene 变了 copy 自动切到对应配置
  const copy = useMemo<SceneCopy>(() => SCENE_COPY[scene], [scene]);

  return (
    <SceneContext.Provider value={{ scene, setScene, copy }}>
      {children}
    </SceneContext.Provider>
  );
}

export function useScene() {
  const ctx = useContext(SceneContext);
  if (!ctx) {
    throw new Error("useScene must be used within a SceneProvider");
  }
  return ctx;
}

/**
 * 直接拿当前场景的文案配置。
 * 用法：
 *   const { roomTitle, roomSlogan } = useSceneCopy();
 *   <h1>{roomTitle}</h1>
 */
export function useSceneCopy(): SceneCopy {
  return useScene().copy;
}
