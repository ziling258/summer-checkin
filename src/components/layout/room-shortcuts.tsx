"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { sendClock } from "@/lib/room-command";
import { SCENE_COPY, SEASONS } from "@/lib/scene-meta";
import { useScene } from "@/context/scene-context";
import { formatLocalDate } from "@/lib/date";
import { typing } from "@/lib/room-media";

export function RoomShortcuts({ owner }: { owner: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const { setScene } = useScene();
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator)
      void navigator.serviceWorker.register("/study-worker.js").catch(() => {});
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !e.repeat && !typing(e.target)) {
        e.preventDefault();
        setQuery("");
        dialog.current?.showModal();
      }
    }
    function check() {
      try {
        const at = localStorage.getItem("checkin:remind:" + owner);
        const now = new Date();
        const today = formatLocalDate(now);
        const key = "checkin:shown:" + owner;
        if (
          document.hidden ||
          !at ||
          now.toTimeString().slice(0, 5) < at ||
          localStorage.getItem(key) === today
        )
          return;
        localStorage.setItem(key, today);
        void fetch("/api/study/today")
          .then((r) => r.json())
          .then((data) => {
            if (data.checked === false)
              toast.info("今天还没有留下足迹", {
                action: { label: "去打卡", onClick: () => router.push("/checkin") },
              });
          })
          .catch(() => localStorage.removeItem(key));
      } catch {
        /* 本机提醒已关闭 */
      }
    }
    const id = setInterval(check, 30000);
    check();
    window.addEventListener("keydown", shortcut);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", shortcut);
      document.removeEventListener("visibilitychange", check);
    };
  }, [owner, router]);
  const options = [
    ...[
      ["自习室", "/dashboard"],
      ["打卡与小岛", "/checkin"],
      ["学习计划", "/plans"],
      ["阅读文档", "/docs"],
      ["学习复盘与数据导出", "/statistics"],
      ["AI 伴读与知识库", "/agent"],
    ].map(([name, url]) => ({ name, run: () => router.push(url) })),
    ...SEASONS.map((s) => ({ name: "切换到" + SCENE_COPY[s].labelLong, run: () => setScene(s) })),
    {
      name: "继续上次学习",
      run: () => {
        sendClock(owner, { start: true });
        router.push("/dashboard");
      },
    },
  ].filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase()));
  function choose(i: number) {
    dialog.current?.close();
    options[i]?.run();
  }
  return (
    <dialog ref={dialog} className="study-dialog">
      <input
        aria-label="搜索命令"
        placeholder="搜索页面或季节…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (!e.nativeEvent.isComposing && e.key === "Enter" && options.length) choose(0);
        }}
      />
      {options.map(({ name }, i) => (
        <button
          className="block w-full rounded-lg p-2 text-left hover:bg-white/10"
          key={name}
          onClick={() => choose(i)}
        >
          {name}
        </button>
      ))}
      {!options.length && <p>未找到命令</p>}
      <footer className="text-xs opacity-75">
        空格 暂停或继续 · M 静音 · F 沉浸<button onClick={() => dialog.current?.close()}>关闭</button>
      </footer>
    </dialog>
  );
}
