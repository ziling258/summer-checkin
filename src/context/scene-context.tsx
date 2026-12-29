"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  SCENE_COPY,
  DEFAULT_SCENE,
  SCENE_STORAGE_KEY,
  asSceneType,
  type SceneCopy,
  type SceneType,
} from "@/lib/scene-meta";
export {
  SCENE_COPY,
  DEFAULT_SCENE,
  SCENE_STORAGE_KEY,
  asSceneType,
  getSceneCopy,
  type SceneCopy,
  type SceneType,
} from "@/lib/scene-meta";

import { initialStyle, roomSchema, type RoomStyle } from "@/lib/room-style";
import { toast } from "sonner";
interface SceneContextValue {
  owner: string;
  style: RoomStyle;
  update: (patch: Partial<RoomStyle>) => void;
  connect: (owner: string, value: unknown) => () => void;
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

function applyScene(next: SceneType) {
  document.documentElement.dataset.scene = next;
  try {
    localStorage.setItem(SCENE_STORAGE_KEY, next);
  } catch {
    /* 无痕模式仍可切换 */
  }
  window.dispatchEvent(new Event(eventName));
}

function subscribe(notify: () => void) {
  function sync() {
    try {
      document.documentElement.dataset.scene = asSceneType(localStorage.getItem(SCENE_STORAGE_KEY));
    } catch {
      /* 当前标签页保留原场景 */
    }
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
function applyMotion(enabled: boolean | null) {
  const value = enabled === null ? "" : enabled ? "on" : "off";
  document.documentElement.dataset.motion = value;
  try {
    localStorage.setItem(motionKey, value);
  } catch {
    /* 仅保留本次选择 */
  }
  window.dispatchEvent(new Event("season-motion"));
}
function subscribeMotion(notify: () => void) {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  function sync() {
    try {
      document.documentElement.dataset.motion = localStorage.getItem(motionKey) ?? "";
    } catch {
      /* 使用系统设置 */
    }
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
  const [settings, setSettings] = useState({ owner: "", style: initialStyle, dirty: false });
  const pending = useRef<(() => void) | null>(null);
  const connect = useCallback((owner: string, value: unknown) => {
    const result = roomSchema.safeParse(value);
    const style = result.success
      ? result.data
      : {
          ...initialStyle,
          scene: readScene(),
          motion: document.documentElement.dataset.motion ? motionEnabled() : null,
        };
    applyScene(style.scene);
    applyMotion(style.motion);
    setSettings({ owner, style, dirty: false });
    return () => {
      pending.current?.();
      setSettings({ owner: "", style: initialStyle, dirty: false });
    };
  }, []);
  const update = useCallback((patch: Partial<RoomStyle>) => {
    if (patch.scene) applyScene(patch.scene);
    if (patch.motion !== undefined) applyMotion(patch.motion);
    const nextScene = patch.scene ?? readScene();
    setSettings((prev) => ({
      ...prev,
      style: { ...prev.style, ...patch, scene: nextScene },
      dirty: true,
    }));
  }, []);
  useEffect(() => {
    if (!settings.dirty || !settings.owner) return;
    async function save() {
      if (pending.current !== save) return;
      pending.current = null;
      try {
        const response = await fetch("/api/room/style", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...settings.style, owner: settings.owner }),
          keepalive: true,
          redirect: "error",
        });
        if (!response.ok) throw Error();
      } catch {
        toast.error("外观暂未同步，请检查网络后重试");
      }
    }
    pending.current = save;
    const timer = setTimeout(save, 300);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [settings]);
  const setScene = useCallback((scene: SceneType) => update({ scene, wallpaper: "" }), [update]);
  return (
    <SceneContext.Provider
      value={{
        scene,
        setScene,
        motion,
        toggleMotion: () => update({ motion: !motion }),
        copy: SCENE_COPY[scene],
        owner: settings.owner,
        style: settings.style,
        update,
        connect,
      }}
    >
      {children}
    </SceneContext.Provider>
  );
}

export function useScene() {
  const ctx = useContext(SceneContext);
  if (!ctx) throw new Error("useScene must be used within a SceneProvider");
  return ctx;
}

export function useSceneCopy() {
  return useScene().copy;
}

export function RoomSync({ owner, value }: { owner: string; value: unknown }) {
  const { connect } = useScene();
  const [initial] = useState(value);
  useEffect(() => connect(owner, initial), [connect, owner, initial]);
  return null;
}
