"use client";
import { useScene } from "@/context/scene-context";
export function SceneOverlay() {
  const {
    style: { shade },
  } = useScene();
  return (
    <div
      aria-hidden="true"
      className="bg-video-overlay"
      style={{
        opacity: Math.min(1, shade / 50),
        backgroundColor: "rgba(5,10,20," + Math.max(0, (shade - 50) / 65) + ")",
      }}
    />
  );
}
