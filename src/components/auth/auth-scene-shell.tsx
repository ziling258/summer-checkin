"use client";

import Link from "next/link";
import { AmbientSound } from "@/components/dashboard/ambient-sound";
import { useSceneCopy } from "@/context/scene-context";
import { ArrowLeft, Leaf, ShieldCheck, TrendUp, Sparkle } from "@phosphor-icons/react";
export function AuthSceneShell({ children }: { children: React.ReactNode }) {
  const copy = useSceneCopy();

  return (
    <div className={`relative flex min-h-[100dvh] items-stretch overflow-hidden`}>
      <div className="absolute right-5 top-5 z-40"><AmbientSound /></div>
      {/* 左侧 — 视频 / 图片 背景（仅大屏展示） */}
      <section className="relative hidden min-h-[100dvh] flex-1 flex-col justify-between overflow-hidden p-12 lg:flex xl:p-16">


        {/* 遮罩 — 让文字可读 */}
        <div className={`absolute inset-0 bg-gradient-to-br from-black/50 via-black/30 to-background/85`} />

        <div className="relative z-10 flex h-full flex-col justify-between">
          {/* Logo */}
          <Link href="/" className="inline-flex items-center gap-2.5 text-base font-semibold text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
              <Leaf className="h-5 w-5" weight="fill" />
            </span>
            Summer <span className="-ml-1 text-primary">Checkin</span>
          </Link>

          {/* 主文案 */}
          <div className="max-w-lg">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-[11px] font-medium text-primary">
              <Sparkle className="size-3" weight="fill" />
              <span>{copy.labelLong} · 自习室</span>
            </div>
            <h1 className="mt-5 max-w-xl text-[42px] font-semibold leading-[1.15] tracking-tight text-white drop-shadow-lg xl:text-[48px]">
              让每一次专注
              <br />
              <span className="text-primary">都留下生长的痕迹</span>
            </h1>
            <p className={`mt-5 max-w-md text-[15px] leading-7 drop-shadow text-white/85`}>
              {copy.roomSlogan}
            </p>
          </div>

          {/* 底部：返回产品进入页 + 特性 */}
          <div className="flex flex-col gap-5">
            <Link
              href="/"
              className="group inline-flex w-fit items-center gap-2 rounded-full border-2 border-primary-foreground bg-primary px-5 py-2 text-[13px] font-bold text-primary-foreground shadow-[0_0_0_0_var(--primary-foreground,#051612)] transition-all duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-y-1 hover:translate-x-[-2px] hover:shadow-[4px_6px_0_0_var(--primary-foreground,#051612)] active:translate-y-0.5 active:translate-x-[1px] active:shadow-[0_0_0_0_var(--primary-foreground,#051612)]"
            >
              <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" weight="bold" />
              返回产品进入页
            </Link>
            <div className={`flex gap-6 text-[12px] text-white/70`}>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="size-4 text-primary" />
                数据只属于你
              </span>
              <span className="flex items-center gap-1.5">
                <TrendUp className="size-4 text-primary/70" />
                看见持续的进步
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 右侧 — 表单（窄列）。bg-background 读自 [data-scene] 对应主题 CSS 变量 */}
      <section className="relative flex min-h-[100dvh] w-full items-center overflow-hidden lg:bg-background lg:w-[480px] lg:shrink-0 xl:w-[520px]">


        <div className={`absolute inset-0 bg-background/80 lg:hidden`} />

        {/* Mobile logo */}
        <Link href="/" className="absolute left-6 top-6 z-20 inline-flex items-center gap-2 text-sm font-semibold text-white lg:hidden">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Leaf className="size-4" weight="fill" />
          </span>
          Summer Checkin
        </Link>

        {/* 表单容器 */}
        <div className="relative z-10 w-full px-5 py-24 sm:px-10 lg:px-12 lg:py-16">
          <div className="mx-auto w-full max-w-[360px] px-1 sm:px-0">
            {children}
          </div>
        </div>
      </section>
    </div>
  );
}
