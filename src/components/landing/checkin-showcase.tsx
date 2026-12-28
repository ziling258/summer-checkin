"use client";

import { Check } from "@phosphor-icons/react";
import { useScene } from "@/context/scene-context";
import { SEASONS, SCENE_COPY } from "@/lib/scene-meta";

export function CheckinShowcase() {
  const { scene, setScene } = useScene();
  return (
    <section id="checkin" className="border-y border-white/10 bg-background/90 px-[6vw] py-20 text-white md:py-28">
      <div className="mx-auto max-w-7xl">
        <h2 className="season-type text-3xl tracking-wider md:text-5xl">一片湖，四季风景</h2>
        <p className="mt-5 text-sm leading-7 text-white/70">选一处自习。打开右上角的声音面板，可以单独听自然声或配乐。</p>
        <div className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
          {SEASONS.map((id) => {
            const item = SCENE_COPY[id];
            return (
              <button key={id} type="button" onClick={() => setScene(id)} aria-pressed={scene === id}
                style={{ backgroundImage: `linear-gradient(transparent 30%, #07121ce0), url("${item.thumb}")` }}
                className={`relative flex aspect-[4/5] flex-col justify-end rounded-2xl bg-cover bg-center p-4 text-left transition md:p-6 ${scene === id ? "ring-2 ring-primary" : "opacity-75 hover:opacity-100"}`}>
                {scene === id && <Check className="absolute right-3 top-3 size-6 rounded-full bg-primary p-1 text-primary-foreground" weight="bold" />}
                <span className="season-type text-lg tracking-wide md:text-2xl">{item.labelLong}</span>
                <span className="mt-2 text-xs leading-5 text-white/80">{item.sceneHint}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
