"use client";
import { useState, useEffect } from "react";
import { sendClock } from "@/lib/room-command";
import { toast } from "sonner";

type Shortcut = { url: string; title: string };
export function Launchpad({ owner }: { owner: string }) {
  const key = "room:links:" + owner;
  const [links, setLinks] = useState<Shortcut[]>([]);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (Array.isArray(saved))
        queueMicrotask(() =>
          setLinks(saved.filter((x) => typeof x?.url === "string" && /^https?:\/\//.test(x.url))),
        );
    } catch {
      /* 保持空列表 */
    }
  }, [key]);
  function save(list: Shortcut[]) {
    setLinks(list);
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {
      toast.error("无法保存常用网站");
    }
  }
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-white">
      <button
        className="rounded-full border border-white/25 bg-black/25 px-3 py-2"
        onClick={() => sendClock(owner, { start: true })}
      >
        继续上次学习
      </button>
      <details className="relative z-20">
        <summary className="cursor-pointer rounded-full bg-black/25 px-3 py-2">常用网站</summary>
        <div className="absolute -left-28 top-full mt-2 grid w-72 gap-3 rounded-2xl border border-white/15 bg-[#141e24] p-4 shadow-xl">
          {links.map((link, i) => (
            <div key={i} className="flex justify-between">
              <a
                className="truncate underline underline-offset-4"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {link.title} ↗
              </a>
              <button
                aria-label={"删除" + link.title}
                onClick={() => save(links.filter((x) => x !== link))}
              >
                ×
              </button>
            </div>
          ))}
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              try {
                const url = new URL(String(data.get("url")));
                if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
                  throw Error();
                save([
                  ...links,
                  { title: String(data.get("title")).trim() || url.hostname, url: url.href },
                ]);
                form.reset();
              } catch {
                toast.error("请填写 http 或 https 网站网址");
              }
            }}
          >
            <input
              className="rounded border border-white/20 p-2"
              name="title"
              maxLength={30}
              placeholder="网站名称"
            />
            <input
              required
              type="url"
              name="url"
              placeholder="https://…"
              className="rounded border border-white/20 p-2"
            />
            <button className="study-primary">添加网站</button>
          </form>
        </div>
      </details>
    </div>
  );
}
