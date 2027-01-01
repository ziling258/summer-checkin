"use client";
import { useEffect, useState } from "react";
import { ArrowsOut, ArrowsIn } from "@phosphor-icons/react";
import { useScene } from "@/context/scene-context";
import { useTodos } from "@/lib/use-todos";
import { typing } from "@/lib/room-media";
import { SceneSelector } from "@/components/island/scene-selector";
import { AmbientSound } from "@/components/dashboard/ambient-sound";
import { FocusTimer } from "./focus-timer";
import { LocalTodoPanel } from "./local-todo-panel";
import { Launchpad } from "./pomodoro-station";
import type { Item } from "@/lib/study-clock";

export function RainforestFocusRoom({ userId, plans }: { userId: string; plans: Item[] }) {
  const [immersive, setImmersive] = useState(false);
  const { copy } = useScene();
  const list = useTodos();
  useEffect(() => {
    document.body.classList.toggle("rainforest-immersive", immersive);
    function onKey(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        document.querySelector("dialog[open],[role=dialog]")
      )
        return;
      if (e.key === "Escape") setImmersive(false);
      else if (e.key.toLowerCase() === "f" && !typing(e.target)) setImmersive((v) => !v);
    }
    const enter = () => setImmersive(true);
    let timer: number;
    function wake() {
      window.clearTimeout(timer);
      document.body.classList.remove("room-idle");
      if (immersive) timer = window.setTimeout(() => document.body.classList.add("room-idle"), 4500);
    }
    wake();
    window.addEventListener("room:immerse", enter);
    for (const name of ["pointermove", "pointerdown", "keydown"]) window.addEventListener(name, wake);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.classList.remove("rainforest-immersive");
      window.clearTimeout(timer);
      document.body.classList.remove("room-idle");
      window.removeEventListener("room:immerse", enter);
      for (const name of ["pointermove", "pointerdown", "keydown"]) window.removeEventListener(name, wake);
      window.removeEventListener("keydown", onKey);
    };
  }, [immersive]);
  return (
    <div
      className={
        immersive
          ? "fixed inset-0 z-[60] flex flex-col justify-center overflow-auto bg-black/25"
          : "flex flex-1 flex-col px-4 pt-24 pb-8 sm:px-8"
      }
    >
      <header data-focus-controls
        className={
          immersive
            ? "absolute inset-x-5 top-5 z-10 flex items-center justify-between"
            : "relative mb-6 flex items-start justify-between gap-2"
        }
      >
        <div hidden={immersive}>
          <SceneSelector />
          <h1 className="season-type mt-4 text-3xl tracking-wide drop-shadow-md md:text-4xl">
            {copy.roomTitle}
          </h1>
          <p className="mt-2 text-sm text-white/85 [text-shadow:0_1px_6px_#090e18]">{copy.roomSlogan}</p>
          <Launchpad owner={userId} />
        </div>
        <button
          data-tour="focus-immersive"
          className={
            "flex shrink-0 items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-lg " +
            (immersive ? "" : "absolute right-0 top-0")
          }
          onClick={(e) => {
            e.currentTarget.blur();
            setImmersive((v) => !v);
          }}
        >
          {immersive ? (
            <>
              <ArrowsIn />
              退出沉浸
            </>
          ) : (
            <>
              <ArrowsOut />
              沉浸模式
            </>
          )}
        </button>
        {immersive && <AmbientSound />}
      </header>
      <div
        className={
          immersive
            ? "mx-auto w-full"
            : "flex flex-1 flex-col items-center justify-between gap-7 md:flex-row"
        }
      >
        <div
          className={
            immersive
              ? ""
              : "w-full max-w-sm rounded-3xl border border-white/15 bg-black/30 shadow-xl backdrop-blur-md md:w-[46%] md:max-w-[22rem]"
          }
        >
          <FocusTimer userId={userId} plans={plans} todos={list.todos} immersive={immersive} />
        </div>
        <div hidden={immersive} className="w-full max-w-sm shrink-0 md:w-[36%] md:max-w-[20rem]">
          <LocalTodoPanel list={list} />
        </div>
      </div>
    </div>
  );
}
