"use client";

import { useEffect, useRef, useState } from "react";
import { CaretDown, Flower, Leaf, CloudRain, Snowflake } from "@phosphor-icons/react";
import { useScene } from "@/context/scene-context";
import { SEASONS, SCENE_COPY, type SceneType } from "@/lib/scene-meta";

import {WallpaperControls} from './wallpaper-controls';
const icons = { spring: Flower, summer: CloudRain, autumn: Leaf, winter: Snowflake };
export function SeasonIcon({ id }: { id: SceneType }) {
  const Icon = icons[id];
  return <Icon size={20} weight="duotone" aria-hidden="true" />;
}

export function SceneSelector() {
  const { scene, copy, setScene } = useScene();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <div
      ref={root}
      className="relative z-30 inline-block"
      data-tour="scene-selector"
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label={`切换季节，当前为${copy.labelLong}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-3 py-2 text-xs whitespace-nowrap text-white backdrop-blur-md"
      >
        <SeasonIcon id={scene} />
        <span className="hidden sm:inline">{copy.labelLong}</span>
        <span className="sm:hidden">{copy.labelShort}</span>
        <CaretDown />
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-2 max-h-[calc(100dvh-11rem)] overflow-y-auto w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-white/10 bg-background/95 p-3 shadow-xl">
          <SeasonGrid
            scene={scene}
            onSelect={(id) => {
              setScene(id);
              setOpen(false);
            }}
          />
          <WallpaperControls />
        </div>
      )}
    </div>
  );
}

export function SeasonGrid({ scene, onSelect }: {
  scene?: string;
  onSelect: (id: SceneType) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {SEASONS.map((id) => (
        <button type="button" key={id} aria-label={SCENE_COPY[id].labelLong} aria-pressed={scene === id} onClick={() => onSelect(id)}
          className={`flex h-20 items-end rounded-xl bg-cover bg-center p-3 text-sm text-white ${scene === id ? "ring-2 ring-primary" : ""}`}
          style={{ backgroundImage: `linear-gradient(transparent, #06080ca8), url("${SCENE_COPY[id].thumb}")` }}>
          {SCENE_COPY[id].labelLong}
        </button>
      ))}
    </div>
  );
}
