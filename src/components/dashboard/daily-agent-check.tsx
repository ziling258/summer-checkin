"use client";

import { useEffect, useRef } from "react";
import { formatLocalDate } from "@/lib/date";

/**
 * 每次页面加载时检查当前用户今天是否已运行过 daily agent，
 * 走需要登录态的单用户接口 POST /api/agent/daily-check（不调用需要 CRON_SECRET 的 /api/agent/cron/daily）。
 */
export function DailyAgentCheck({ userId }: { userId: string }) {
  const triggered = useRef(false);

  useEffect(() => {
    if (triggered.current) return;
    triggered.current = true;

    const today = formatLocalDate(new Date());
    const lastCheckKey = `agent-daily-check:${userId}:${today}`;
    try {
      if (window.localStorage.getItem(lastCheckKey)) {
        return;
      }
    } catch {
      // 隐私模式等场景继续由服务端幂等判断
    }

    fetch("/api/agent/daily-check", { method: "POST" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { success?: boolean; reason?: string } | null) => {
        if (!data?.success) return;
        // 未配置 BYOK 时不写入当日已完成标记，用户填好 Key 刷新后即可触发
        if (data.reason === "api_not_configured") return;
        try {
          window.localStorage.setItem(lastCheckKey, "1");
        } catch {
          // ignore
        }
      })
      .catch(() => {
        // 静默失败，下次访问再试
      });
  }, [userId]);

  return null;
}
