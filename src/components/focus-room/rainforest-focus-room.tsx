"use client";

import { useEffect, useState } from "react";
import { ArrowsOut } from "@phosphor-icons/react";
import { PomodoroStation } from "./pomodoro-station";
import { LocalTodoPanel } from "./local-todo-panel";
import { LongPressExit } from "./long-press-exit";
import { randomQuote } from "@/lib/quotes";
import { SceneSelector } from "@/components/island/scene-selector";
import { AmbientSound } from "@/components/dashboard/ambient-sound";
import { useScene, useSceneCopy } from "@/context/scene-context";

export function RainforestFocusRoom({ userId }: { userId: string }) {
  const [immersive, setImmersive] = useState(false);
  const { scene } = useScene();
  const { roomTitle, roomSlogan } = useSceneCopy();
  const [quote, setQuote] = useState(() => randomQuote(scene));

  // 挂到 body 上复用 .rainforest-immersive 规则：隐藏顶部导航 / 悬浮球 / 环境音，并锁定滚动
  useEffect(() => {
    if (immersive) document.body.classList.add("rainforest-immersive");
    else document.body.classList.remove("rainforest-immersive");
    return () => document.body.classList.remove("rainforest-immersive");
  }, [immersive]);

  function enterImmersive() {
    setQuote(randomQuote(scene));
    // 沉浸覆盖层是透明的，进入前先让当前输入框失焦，避免页面光标的闪烁透过覆盖层显示
    if (typeof document !== "undefined") {
      (document.activeElement as HTMLElement | null)?.blur?.();
    }
    setImmersive(true);
  }

  if (immersive) {
    return (
      <div className="fixed inset-0 z-[60] flex bg-black/20 select-none flex-col items-center justify-center px-6">
        <div className="absolute right-5 top-5"><AmbientSound /></div>
        <PomodoroStation userId={userId} immersive />
        <p className="mt-10 max-w-md cursor-default text-center text-sm font-light leading-relaxed tracking-wide text-white/80">
          「{quote}」
        </p>
        <LongPressExit onExit={() => setImmersive(false)} />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col px-4 pt-24 pb-8 sm:px-8">
      {/* 标题 */}
      <header className="relative mb-8 flex shrink-0 items-start justify-between gap-3">
        <div>
          <SceneSelector />
          <h1 className="season-type mt-4 text-3xl tracking-wide drop-shadow-md md:text-4xl">{roomTitle}</h1>
          <p className="mt-3 text-sm text-white/85 [text-shadow:0_1px_6px_#090e18]">{roomSlogan}</p>
        </div>
        <button
          type="button"
          data-tour="focus-immersive"
          onClick={enterImmersive}
          className="absolute right-0 top-0 flex shrink-0 items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-lg shadow-primary/30 transition hover:scale-[1.03] hover:bg-primary/90 active:scale-95"
        >
          <ArrowsOut className="size-4" weight="bold" />
          沉浸模式
        </button>
      </header>

      {/* 三栏：番茄钟 | 背景 | 待办 */}
      <div className="flex flex-1 flex-col items-center justify-between gap-8 md:flex-row">
        <div className="flex w-full max-w-sm shrink-0 items-center rounded-3xl bg-black/20 pt-5 backdrop-blur-sm md:w-[44%] md:max-w-[22rem]">
          <PomodoroStation userId={userId} onStart={enterImmersive} />
        </div>
        <div className="w-full max-w-sm shrink-0 md:w-[36%] md:max-w-[20rem]">
          <LocalTodoPanel />
        </div>
      </div>
    </div>
  );
}
