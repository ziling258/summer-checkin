"use client";

import Link from "next/link";
import { ArrowRight, ArrowDown, Leaf } from "@phosphor-icons/react";
import { AmbientSound } from "@/components/dashboard/ambient-sound";
import { useScene } from "@/context/scene-context";
import { SEASONS, SCENE_COPY } from "@/lib/scene-meta";
import { SeasonIcon } from "@/components/island/scene-selector";

export function Hero() {
  const { scene, setScene, copy } = useScene();
  return (
    <section className="season-hero relative flex min-h-[100svh] flex-col px-[6vw] pb-9 pt-6 text-white md:pb-14 md:pt-9">
      <div className="landing-hero-overlay pointer-events-none absolute inset-0" />
      <nav className="relative z-20 mx-auto flex w-full max-w-[1440px] items-center justify-between" aria-label="首页导航">
        <Link href="/" className="flex items-center gap-2 font-medium tracking-wide">
          <Leaf weight="duotone" className="size-7 text-primary" /> Summer Checkin
        </Link>
        <AmbientSound showLabel />
      </nav>
      <div className="relative mx-auto flex w-full max-w-[1440px] flex-1 flex-col items-start justify-center py-16 md:py-20">
        <div aria-live="polite" className="flex items-center gap-3 text-sm tracking-[.24em] text-primary">
          <span className="h-px w-10 bg-current" />{copy.labelLong}
        </div>
        <h1 className="season-type mt-6 text-[clamp(2.6rem,6vw,6rem)] leading-[1.27] font-medium tracking-[.045em] drop-shadow-lg">
          给自己一段<br />安静的时光
        </h1>
        <p className="mt-5 max-w-[19em] text-[15px] leading-7 tracking-wide text-white/90 [text-shadow:0_1px_8px_#111827] sm:max-w-none sm:text-base">
          制定计划，专注学习，在四季里留下每天的足迹。
        </p>
        <Link href="/login" className="mt-9 inline-flex items-center gap-6 rounded-full bg-primary px-6 py-3.5 text-sm font-semibold tracking-widest text-primary-foreground transition hover:brightness-105">
          进入自习室 <ArrowRight weight="bold" size={17} />
        </Link>
      </div>
      <div className="relative mx-auto flex w-full max-w-[1440px] items-end justify-between">
        <div role="group" aria-label="切换季节" className="grid w-full max-w-xl grid-cols-4 gap-3 md:gap-6">
          {SEASONS.map((id) => (
            <button key={id} type="button" aria-pressed={id === scene} onClick={() => setScene(id)}
              className={`flex items-center justify-center gap-2 border-t py-4 text-[15px] tracking-widest transition-colors sm:justify-start ${id === scene ? "border-primary text-primary" : "border-white/35 text-white/75 hover:border-white hover:text-white"}`}>
              <SeasonIcon id={id} />{SCENE_COPY[id].labelShort}
            </button>
          ))}
        </div>
        <Link href="#features" className="mb-4 hidden items-center gap-3 text-sm tracking-wider text-white/80 transition hover:text-white md:flex">
          探索功能 <ArrowDown />
        </Link>
      </div>
    </section>
  );
}
