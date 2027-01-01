"use client";
import { useEffect, useRef, useState } from "react";
import { useScene } from "@/context/scene-context";
import { localWallpaper } from "@/lib/local-media";
import { animateSeason } from "./season-motion";
import { toast } from "sonner";

function Wallpaper({ source, owner, motion }: { source: string; owner: string; motion: boolean }) {
  const [media, setMedia] = useState({ url: source === "local" ? "" : source, video: false });
  const video = useRef<HTMLVideoElement>(null);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const reload = () => refresh((n) => n + 1);
    window.addEventListener("room:wallpaper", reload);
    return () => window.removeEventListener("room:wallpaper", reload);
  }, []);
  useEffect(() => {
    if (source !== "local") return;
    let alive = true,
      url = "";
    localWallpaper(owner)
      .then((file) => {
        if (!alive) return;
        if (!file) {
          toast.info("此设备没有本地壁纸，已显示四季背景");
          return;
        }
        url = URL.createObjectURL(file);
        setMedia({ url, video: file.type.startsWith("video/") });
      })
      .catch(() => toast.error("读取本地壁纸失败"));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [owner, source, revision]);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    function sync() {
      if (motion && !document.hidden) void el?.play().catch(() => {});
      else el?.pause();
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [motion, media]);
  if (!media.url) return null;
  const failed = () => {
    setMedia({ url: "", video: false });
    toast.error("无法加载壁纸，已恢复四季背景");
  };
  const props = {
    className: "absolute inset-0 size-full object-cover",
    src: media.url,
    onError: failed,
  };
  if (media.video) return <video ref={video} muted playsInline loop {...props} />;
  // 本地 blob 与用户选择的外链都仅在浏览器中加载。
  // eslint-disable-next-line @next/next/no-img-element
  return <img alt="" referrerPolicy="no-referrer" {...props} />;
}
export function BackgroundVideo() {
  const { scene, copy, motion, style, owner } = useScene();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [light, setLight] = useState(1);
  useEffect(() => {
    function sync() {
      const local = new Date();
      const h = local.getHours() + local.getMinutes() / 60;
      setLight(0.7 + 0.3 * Math.min(1, Math.max(0, (6.5 - Math.abs(h - 12)) / 1.5)));
    }
    sync();
    const id = setInterval(sync, 60000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (motion && canvas.current) return animateSeason(canvas.current, scene);
  }, [motion, scene]);
  return (
    <div aria-hidden="true" className="bg-video overflow-hidden">
      <div
        className="absolute -inset-[2%] transition-[filter] duration-700"
        style={{
          filter:
            "brightness(" +
            style.brightness * (style.dusk ? light : 1) +
            "%) blur(" +
            style.blur +
            "px)",
        }}
      >
        <div
          key={scene}
          className="season-view absolute inset-0 bg-cover bg-center motion-safe:animate-[bg-fade-in_700ms_ease]"
          style={{ backgroundImage: "url(" + copy.image + ")" }}
        />
        {style.wallpaper && (
          <Wallpaper
            key={owner + style.wallpaper}
            owner={owner}
            motion={motion}
            source={style.wallpaper}
          />
        )}
      </div>
      {motion && <canvas ref={canvas} className="absolute inset-0 size-full" />}
    </div>
  );
}
