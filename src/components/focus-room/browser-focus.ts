import { useEffect, useRef } from "react";
import { toast } from "sonner";
import type { Clock, SessionInput } from "@/lib/study-clock";

// 离线时按账号和会话分开暂存，重试交由服务端主键去重。
export async function settle(owner: string, item: SessionInput): Promise<void> {
  const key = "focus:pending:" + owner + ":" + item.sessionId;
  let saved = false;
  try {
    localStorage.setItem(key, JSON.stringify(item));
    saved = true;
  } catch {
    /* 仍尝试在线提交 */
  }
  try {
    const response = await fetch("/api/focus/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...item, owner }),
      redirect: "error",
      keepalive: true,
    });
    const reason = response.status === 400 ? (await response.json()).code : null;
    if (reason === "OUT_OF_RANGE") {
      if (saved) localStorage.removeItem(key);
      toast.error("专注记录超出可结算时间，已停止重试，请检查设备时间");
      return;
    }
    if (reason === "BINDING_MISSING" && (item.planId || item.todoId)) {
      toast.info("关联项目已不可用，仅记录专注时长");
      return settle(owner, { ...item, planId: undefined, todoId: undefined });
    }
    if (!response.ok) throw Error();
    if (saved) localStorage.removeItem(key);
    toast.success("已记录 " + item.durationMinutes + " 分钟专注");
  } catch {
    toast.error(saved ? "记录暂存本机，联网后重试" : "保存失败，请检查网络和浏览器存储权限");
  }
}
type PiPWindow = Window & {
  documentPictureInPicture?: {
    requestWindow: (options: { width: number; height: number }) => Promise<Window>;
  };
};
export function useBrowserFocus(c: Clock, time: string, label: string, owner: string) {
  const pip = useRef<Window | null>(null);
  const running = !!c.since;
  useEffect(() => {
    function flush() {
      try {
        for (const k of Object.keys(localStorage))
          if (k.startsWith("focus:pending:" + owner + ":"))
            void settle(owner, JSON.parse(localStorage.getItem(k)!));
      } catch {
        /* 本地存储不可用 */
      }
    }
    flush();
    window.addEventListener("online", flush);
    return () => {
      window.removeEventListener("online", flush);
      pip.current?.close();
    };
  }, [owner]);
  useEffect(() => {
    const before = document.title;
    if (running || c.spent) document.title = time + " · " + label;
    if (pip.current && !pip.current.closed) pip.current.document.body.textContent = label + "  " + time;
    return () => {
      document.title = before;
    };
  }, [time, label, running, c.spent]);
  useEffect(() => {
    document.body.dataset.rest = String(c.rest);
    window.dispatchEvent(new Event("room:rest"));
    return () => {
      delete document.body.dataset.rest;
      window.dispatchEvent(new Event("room:rest"));
    };
  }, [c.rest]);
  useEffect(() => {
    if (!running) return;
    let lock: WakeLockSentinel | undefined,
      disposed = false;
    async function sync() {
      if (document.hidden) {
        if (c.warn && !c.rest) toast.info("已离开自习页，计时仍在继续");
        return;
      }
      if (!c.awake || !navigator.wakeLock) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (disposed) await next.release();
        else lock = next;
      } catch {
        toast.info("设备暂时无法保持亮屏");
      }
    }
    void sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      disposed = true;
      void lock?.release();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [running, c.awake, c.warn, c.rest]);
  return async () => {
    const api = (window as PiPWindow).documentPictureInPicture;
    if (!api) return toast.info("当前浏览器不支持 Document PiP 小窗");
    try {
      const win = await api.requestWindow({ width: 300, height: 130 });
      pip.current = win;
      win.document.body.style.cssText =
        "margin:0;background:#162722;color:#d4f6e2;font:24px system-ui;display:grid;place-items:center;height:100vh;font-variant-numeric:tabular-nums";
      win.document.body.textContent = label + "  " + time;
    } catch {
      toast.info("无法打开悬浮小窗");
    }
  };
}
