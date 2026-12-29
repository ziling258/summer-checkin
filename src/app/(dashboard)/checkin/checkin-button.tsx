"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { rewardInterval } from "@/lib/checkin-calendar";
import { dailyCheckin, claimStreakCards } from "./actions";
import { toast } from "sonner";
import { useScene } from "@/context/scene-context";

export function CheckinButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const { scene, copy } = useScene();
  const { visitButtonLabel, visitSuccessToast } = copy;

  async function handleCheckin() {
    setLoading(true);
    try {
      const result = await dailyCheckin(undefined, scene);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      if (result.data?.created) toast.success(visitSuccessToast);
      else toast.info("今天已经来过了");
      router.refresh();
    } catch {
      toast.error("未能确认签到结果，请重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      onClick={handleCheckin}
      disabled={loading}
      aria-busy={loading}
      data-tour="checkin-button"
      className="group relative inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-lg shadow-black/20 transition-all hover:bg-primary/92 active:scale-95 disabled:opacity-60"
    >
      <span className="absolute inset-0 rounded-2xl bg-gradient-to-r from-primary/0 via-white/10 to-primary/0 opacity-0 transition-opacity group-hover:opacity-100" />
      {loading ? (
        <>
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground/25 border-t-primary-foreground" />
          正在记录
        </>
      ) : (
        <>
          <svg
            className="relative h-6 w-6"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 12h2" />
            <path d="M6 8c0-2.2 1.8-4 4-4s4 1.8 4 4c0 3.3-4 7-4 7s-4-3.7-4-7Z" />
            <path d="M20 12h2" />
            <path d="M14 8c0-2.2 1.8-4 4-4s4 1.8 4 4c0 3.3-4 7-4 7s-4-3.7-4-7Z" />
          </svg>
          <span className="relative">{visitButtonLabel}</span>
        </>
      )}
    </button>
  );
}

function savePoster(days: number, title: string, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 1200;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const fill = ctx.createLinearGradient(0, 0, 0, 1200);
  fill.addColorStop(0, color);
  fill.addColorStop(1, "#192e38");
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, 900, 1200);
  ctx.fillStyle = "#fff9";
  ctx.beginPath();
  ctx.arc(630, 330, 135, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = "rgba(12,39,46,.45)";
    ctx.beginPath();
    ctx.moveTo(0, 1200);
    for (let x = 0; x <= 900; x += 3)
      ctx.lineTo(x, 470 + 110 * i + 70 * Math.sin(x / 130 + i * 4) + 27 * Math.cos(x / 65 + i));
    ctx.lineTo(900, 1200);
    ctx.fill();
  }
  ctx.textAlign = "center";
  ctx.fillStyle = "#15333a";
  ctx.font = "34px serif";
  ctx.fillText("四 季 自 习 室   ·   " + title, 450, 125);
  ctx.fillStyle = "white";
  ctx.font = "150px serif";
  ctx.fillText(String(days), 450, 820);
  ctx.font = "48px serif";
  ctx.fillText("天 连 续 打 卡", 450, 930);
  ctx.font = "30px serif";
  ctx.fillText("一页一页，走到今天。", 450, 1080);
  const a = document.createElement("a");
  a.download = "自习室-" + days + "天.png";
  a.href = canvas.toDataURL();
  a.click();
}
export function CheckinJournal({
  plans,
  owner,
  signed,
  missing,
  used,
  reward,
  balance,
  streak,
  minutes,
  hours,
}: {
  plans: { id: string; name: string }[];
  owner: string;
  signed: boolean;
  missing: string[];
  used: boolean;
  reward: { available: number; progress: number };
  balance: number;
  streak: number;
  minutes: number;
  hours: number;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const { scene, copy } = useScene();
  const [saving, setSaving] = useState(false);
  const canMakeup = !used || balance > 0;
  async function claim() {
    setSaving(true);
    try {
      const result = await claimStreakCards();
      if (!result.success) toast.info(result.error);
      else if (result.data?.count) toast.success("已领取 " + result.data.count + " 张补签卡");
      else toast.info("本次奖励已领取");
      router.refresh();
    } catch {
      toast.error("未能确认领取结果，请刷新查看");
    } finally {
      setSaving(false);
    }
  }
  const reminder = "checkin:remind:" + owner;
  const [at, setAt] = useState("");
  useEffect(() => {
    try {
      const value = localStorage.getItem(reminder);
      if (value) queueMicrotask(() => setAt(value));
    } catch {
      /* 仅本机提醒 */
    }
  }, [reminder]);
  return (
    <>
      <button
        className="text-xs text-white/80 hover:underline"
        onClick={() => modal.current?.showModal()}
      >
        打卡手记 · 补签与里程碑
        {reward.available > 0 && (
          <span className="ml-2 rounded-full bg-primary px-2 py-1 text-primary-foreground">
            可领 {reward.available} 张
          </span>
        )}
      </button>
      <dialog className="study-dialog" ref={modal}>
        <div className="mb-4 flex justify-between">
          <h2 className="text-lg font-semibold">{copy.labelLong} · 足迹</h2>
          <button aria-label="关闭手记" onClick={() => modal.current?.close()}>
            ✕
          </button>
        </div>
        <p className="mb-4 text-xs text-primary">
          今日专注 {minutes} 分钟 · 累计 {hours.toFixed(1)} 小时 · 1 小时点灯，5 小时解锁浮岛
        </p>
        <section
          className="mb-4 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-xs"
          aria-label="连签奖励"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-primary">连签奖励</h3>
              <p className="mt-1">
                奖励卡 {balance} 张 · 月卡 {used ? 0 : 1} 张
              </p>
            </div>
            {reward.available > 0 ? (
              <button type="button" disabled={saving} className="study-primary" onClick={claim}>
                领取 {reward.available} 张补签卡
              </button>
            ) : (
              <span className="text-primary">再签 {rewardInterval - reward.progress} 天可领</span>
            )}
          </div>
          <div
            className="my-3 flex gap-1.5"
            role="progressbar"
            aria-label="下一张补签卡"
            aria-valuemin={0}
            aria-valuemax={rewardInterval}
            aria-valuenow={reward.progress}
          >
            {Array.from({ length: rewardInterval }, (_, index) => (
              <span
                key={index}
                className={
                  "h-1.5 flex-1 rounded-full " + (index < reward.progress ? "bg-primary" : "bg-white/15")
                }
              />
            ))}
          </div>
          <p className="leading-5 text-white/75">
            每连续签到 {rewardInterval} 天可领 1 张，奖励卡可跨月累积。补签可延续足迹，不计入领奖进度。
          </p>
        </section>
        {(!signed || (canMakeup && missing.length > 0)) && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const get = (k: string) => String(data.get(k) ?? "").trim() || undefined;
              setSaving(true);
              try {
                const result = await dailyCheckin(get("mood"), scene, {
                  planId: get("planId"),
                  subject: get("subject"),
                  note: get("note"),
                  day: get("day"),
                  card: used ? "reward" : "monthly",
                });
                if (!result.success) return toast.error(result.error);
                toast.success(result.data?.created ? "已留下足迹" : "当天已签到");
                modal.current?.close();
                form.reset();
                router.refresh();
              } catch {
                toast.error("暂时无法打卡");
              } finally {
                setSaving(false);
              }
            }}
          >
            <label>
              日期
              <select name="day">
                {!signed && <option value="">今天</option>}
                {canMakeup &&
                  missing.map((d) => (
                    <option key={d} value={d}>
                      {d} · 使用{used ? "奖励" : "本月"}补签卡
                    </option>
                  ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label>
                心情
                <select name="mood">
                  <option value="">不填写</option>
                  {["平静", "愉快", "充实", "疲惫", "有点难"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                关联计划
                <select name="planId">
                  <option value="">不关联</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <input placeholder="科目（选填）" name="subject" maxLength={60} />
            <textarea placeholder="一句话心得（选填）" name="note" maxLength={200} />
            <button className="study-primary w-full" disabled={saving}>
              保存打卡
            </button>
          </form>
        )}
        <p className="my-4 text-xs opacity-75">仅可补签过去七天，优先使用每月赠送的 1 张月卡。</p>
        <label>
          每日打卡提醒（页面打开时）
          <input
            type="time"
            value={at}
            onChange={(e) => {
              setAt(e.target.value);
              localStorage.setItem(reminder, e.target.value);
            }}
          />
        </label>
        <p className="mb-3 mt-4 text-xs">最长连续打卡 {streak} 天 · 点击已获得的纪念卡保存海报</p>
        <div className="grid grid-cols-3 gap-2">
          {[7, 30, 100].map((d) => (
            <button
              key={d}
              className="rounded-xl bg-primary/15 py-3 text-primary"
              disabled={streak < d}
              onClick={() => savePoster(d, copy.labelLong, copy.primary)}
            >
              {d} 天
            </button>
          ))}
        </div>
      </dialog>
    </>
  );
}
