"use client";

import { useEffect, useRef } from "react";
import { useScene } from "@/context/scene-context";
import { animateSeason } from "./season-motion";

export function BackgroundVideo() {
  const { scene, copy, motion } = useScene();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (motion && canvas.current) return animateSeason(canvas.current, scene);
  }, [motion, scene]);

  return (
    <div aria-hidden="true" className="bg-video overflow-hidden">
      <div
        key={scene}
        className="season-view absolute -inset-[2%] bg-cover bg-center motion-safe:animate-[bg-fade-in_700ms_ease]"
        style={{ backgroundImage: `url("${copy.image}")` }}
      />
      {motion && <canvas ref={canvas} className="absolute inset-0 size-full" />}
    </div>
  );
}
