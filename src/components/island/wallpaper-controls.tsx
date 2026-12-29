"use client";
import { useState } from "react";
import { useScene } from "@/context/scene-context";
import { remoteImage } from "@/lib/room-style";
import { localWallpaper } from "@/lib/local-media";
import { toast } from "sonner";
export function WallpaperControls() {
  const { owner, style, update } = useScene();
  const [url, setUrl] = useState(style.wallpaper === "local" ? "" : style.wallpaper);
  async function choose(file?: File) {
    if (!file || !owner) return;
    if (
      !/^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm))$/.test(file.type) ||
      file.size > 50 * 1024 * 1024
    )
      return toast.error("请选择 50 MB 以内的图片或 MP4、WebM 视频");
    try {
      await localWallpaper(owner, file);
      update({ wallpaper: "local" });
      window.dispatchEvent(new Event("room:wallpaper"));
      setUrl("");
    } catch {
      toast.error("无法保存本地壁纸，请检查浏览器存储空间");
    }
  }
  return (
    <div className="mt-3 space-y-3 border-t border-current/10 pt-3 text-xs">
      <div className="flex items-center justify-between">
        <label className="cursor-pointer rounded-md bg-primary/15 px-2 py-2">
          选择图片或视频
          <input
            className="sr-only"
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/webm"
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            update({ wallpaper: "", brightness: 100, blur: 0, shade: 50, dusk: false });
            setUrl("");
            void localWallpaper(owner, null).catch(() => toast.error("本地壁纸清理失败"));
          }}
        >
          恢复默认
        </button>
      </div>
      <div className="flex gap-2">
        <input
          aria-label="图片外链"
          className="min-w-0 flex-1 rounded-md border border-current/15 p-2"
          placeholder="https://… 图片外链"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button
          type="button"
          onClick={() => {
            if (remoteImage.safeParse(url).success) update({ wallpaper: url });
            else toast.error("请输入有效的 HTTPS 图片地址");
          }}
        >
          应用
        </button>
      </div>
      <p className="opacity-65">文件仅留在本机，外链和外观设置随账号同步。</p>
      {(
        [
          ["brightness", "亮度", 35, 140],
          ["blur", "模糊", 0, 24],
          ["shade", "遮罩", 0, 100],
        ] as const
      ).map(([k, label, min, max]) => (
        <label key={k} className="flex items-center gap-3">
          {label}
          <input
            type="range"
            className="min-w-0 flex-1 accent-primary"
            min={min}
            max={max}
            value={style[k]}
            onChange={(e) => update({ [k]: e.target.valueAsNumber })}
          />
          <span className="w-9 text-right tabular-nums">
            {style[k]}
            {k === "blur" ? "px" : "%"}
          </span>
        </label>
      ))}
      <label className="flex gap-2">
        <input
          type="checkbox"
          checked={style.dusk}
          onChange={(e) => update({ dusk: e.target.checked })}
        />
        夜间自动调暗背景
      </label>
    </div>
  );
}
