"use client";
import { useEffect, useState, useRef, useEffectEvent } from "react";
import {
  Play,
  Pause,
  SkipForward,
  ArrowCounterClockwise,
  SlidersHorizontal,
  PictureInPicture,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { resumeShared } from "@/lib/study-clock";
import { useBrowserFocus, settle } from "./browser-focus";
import {
  defaults,
  advance,
  earnedMinutes,
  elapsed,
  limit,
  restoreClock,
  type Clock,
  type Item,
} from "@/lib/study-clock";
import { roomCommand } from "@/lib/room-command";
import { useScene } from "@/context/scene-context";
import { typing } from "@/lib/room-media";

function newId() {
  return "focus-" + (crypto.randomUUID?.() ?? Date.now() + "-" + Math.random().toString(36).slice(2));
}
function timeCode(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60].map((v) => String(v).padStart(2, "0")).join(":");
}
export function FocusTimer({
  userId,
  plans,
  todos,
  immersive,
}: {
  userId: string;
  plans: Item[];
  todos: Item[];
  immersive: boolean;
}) {
  const { setScene, owner } = useScene();
  const key = "pomodoro-state:" + userId;
  const [clock, setClock] = useState(defaults);
  const [now, setNow] = useState(0);
  const [ready, setReady] = useState(false);
  const settings = useRef<HTMLDialogElement>(null);
  const endDialog = useRef<HTMLDialogElement>(null);
  const [reset, setReset] = useState(false);
  const [notes, setNotes] = useState("");
  const running = !!clock.since;
  const locked = !!clock.deadline || running || clock.spent > 0;
  const current = elapsed(resumeShared(clock, now), now);
  const stopwatch = clock.up && !clock.rest;
  const text = timeCode(
    stopwatch ? Math.floor(current / 1000) : Math.ceil((limit(clock) - current) / 1000),
  );
  const label = clock.rest ? (clock.round % 4 === 0 ? "长休息" : "休息") : stopwatch ? "正计时" : "专注";
  const task =
    todos.find((t) => t.id === clock.todoId)?.title ??
    plans.find((t) => t.id === clock.planId)?.title ??
    clock.subject;
  const showPiP = useBrowserFocus(clock, text, label, userId);
  function commit(value: Clock) {
    setClock(value);
    setNow(Date.now());
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 本次有效 */
    }
  }
  function update(value: Partial<Clock>) {
    commit({ ...clock, ...value });
  }
  function toggle() {
    if (!ready) return;
    const t = Date.now();
    if (!running && !clock.rest && clock.immersiveStart)
      window.dispatchEvent(new Event("room:immerse"));
    if (!running && clock.deadline) return commit(resumeShared(clock, t));
    update(
      running
        ? { spent: elapsed(clock, t), since: 0 }
        : { since: t, sessionId: clock.sessionId || newId() },
    );
  }
  function record(c: Clock, minutes: number, endedAt: number) {
    if (!c.rest && minutes >= 1)
      void settle(userId, {
        sessionId: c.sessionId || newId(),
        durationMinutes: minutes,
        endedAt,
        subject: c.subject,
        planId: c.planId,
        todoId: c.todoId,
      });
  }
  function finish(save: boolean) {
    if (save) record(clock, earnedMinutes(clock, clock.spent), Math.min(Date.now(), clock.deadline ?? Infinity));
    const next = reset
      ? { ...clock, deadline: undefined, sharedMinutes: undefined, offset: 0, spent: 0, sessionId: "", since: 0 }
      : advance({ ...clock, auto: false }, Date.now(), newId());
    commit({ ...next, auto: clock.auto });
    endDialog.current?.close();
  }
  function stop(restart: boolean) {
    const spent = elapsed(clock, Date.now());
    if (clock.rest || (!spent && !clock.deadline)) {
      commit(
        restart
          ? { ...clock, deadline: undefined, sharedMinutes: undefined, offset: 0, spent: 0, since: 0, sessionId: "" }
          : { ...advance(clock, Date.now(), newId()), since: 0, sessionId: "" },
      );
      return;
    }
    update({ spent, since: 0 });
    setReset(restart);
    endDialog.current?.showModal();
  }
  const tick = useEffectEvent(() => {
    const t = Date.now();
    setNow(t);
    if (!clock.since && (!clock.deadline || t < clock.deadline)) return;
    const active = resumeShared(clock, t);
    if (elapsed(active, t) < limit(active)) return;
    settings.current?.close();
    const endedAt = clock.deadline ?? clock.since + limit(clock) - clock.spent;
    record(active, earnedMinutes(active, limit(active)), endedAt);
    window.dispatchEvent(new Event("room:chime"));
    const message = label + "结束";
    if (clock.alerts && "Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(message, { silent: true });
      } catch {
        toast.info(message);
      }
    } else toast.info(message);
    const next = advance(clock.since ? clock : { ...clock, auto: false }, t, newId());
    next.auto = clock.auto;
    endDialog.current?.close();
    commit(t - endedAt > 60000 ? { ...next, since: 0, sessionId: "" } : next);
  });
  useEffect(() => {
    if (!running && !clock.deadline) return;
    const id = setInterval(() => tick(), 300);
    return () => clearInterval(id);
  }, [running, clock.deadline]);
  useEffect(() => {
    if (owner !== userId) return;
    let live = true;
    function read() {
      try {
        return restoreClock(JSON.parse(localStorage.getItem(key) ?? "null"));
      } catch {
        return defaults;
      }
    }
    function load() {
      if (!live) return;
      setClock(read());
      setNow(Date.now());
      setReady(true);
    }
    function sync(e: StorageEvent) {
      if (e.key === key) load();
    }
    function act() {
      if (!live) return;
      const queue = "room:action:" + userId;
      try {
        const raw = sessionStorage.getItem(queue);
        if (!raw) return;
        sessionStorage.removeItem(queue);
        const cmd = roomCommand.parse(JSON.parse(raw));
        const prev = read();
        if (
          (prev.since || prev.spent || prev.deadline) &&
          (cmd.minutes || cmd.subject || cmd.todoId || cmd.planId || cmd.until)
        ) {
          toast.info("已有计时进度，请先结束本轮");
          return;
        }
        const t = Date.now();
        const duration = cmd.minutes ?? prev.focus;
        if (cmd.until && cmd.until <= t) {
          toast.info("该轮共学已结束");
          return;
        }
        if (cmd.scene) setScene(cmd.scene);
        if (cmd.mix) {
          window.dispatchEvent(new CustomEvent("room:mix", { detail: cmd.mix }));
          toast.info("混音已调整，按 M 可切换声音");
        }
        if (!cmd.minutes && !cmd.subject && !cmd.todoId && !cmd.planId && !cmd.start) return;
        const next = {
          ...prev,
          focus: cmd.until ? prev.focus : duration,
          up: cmd.minutes ? false : prev.up,
          rest: cmd.minutes ? false : prev.rest,
          subject: cmd.subject ?? prev.subject,
          todoId: cmd.todoId ?? prev.todoId,
          planId: cmd.planId ?? prev.planId,
        };
        if (cmd.start && !prev.since) {
          if (prev.deadline && !cmd.until) {
            localStorage.setItem(key, JSON.stringify(resumeShared(prev,t)));
            load();
            return;
          }
          next.since = t;
          next.sessionId = prev.sessionId || newId();
          if (cmd.until) {
            next.deadline = cmd.until;
            next.sharedMinutes = Math.max(1, Math.ceil((cmd.until - t) / 60000));
            next.offset = next.spent = next.sharedMinutes * 60000 - (cmd.until - t);
          }
        }
        localStorage.setItem(key, JSON.stringify(next));
        load();
      } catch {
        toast.error("无法使用此计时设置");
      }
    }
    queueMicrotask(() => {
      if (live) {
        load();
        act();
        try {
          setNotes(localStorage.getItem("room:note:" + userId) ?? "");
        } catch {
          /* 可继续编辑 */
        }
      }
    });
    window.addEventListener("storage", sync);
    window.addEventListener("room:action", act);
    window.addEventListener("room:resume", act);
    return () => {
      live = false;
      window.removeEventListener("storage", sync);
      window.removeEventListener("room:action", act);
      window.removeEventListener("room:resume", act);
    };
  }, [key, userId, owner, setScene]);
  const keypress = useEffectEvent((e: KeyboardEvent) => {
    if (e.code === "Space" && !typing(e.target) && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      toggle();
    }
  });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => keypress(e);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  useEffect(() => {
    const data = running && !clock.rest ? { active: true } : null;
    window.dispatchEvent(new CustomEvent("room:presence", { detail: data }));
    return () => {
      window.dispatchEvent(new CustomEvent("room:presence", { detail: null }));
    };
  }, [running, clock.rest]);
  function openSettings() {
    const form = settings.current?.querySelector("form");
    form?.reset();
    settings.current?.showModal();
  }
  const controls = (
    <div className="flex items-center justify-center gap-5">
      <button aria-label="重置" onClick={() => stop(true)} className="rounded-full bg-white/10 p-3">
        <ArrowCounterClockwise size={18} />
      </button>
      <button
        aria-label={running ? "暂停" : clock.spent ? "继续" : "开始"}
        disabled={!ready}
        onClick={toggle}
        className="rounded-full bg-primary p-4 text-primary-foreground shadow-lg transition hover:scale-105"
      >
        {running ? <Pause weight="fill" size={22} /> : <Play weight="fill" size={22} />}
      </button>
      <button
        aria-label="提前结束或跳过"
        onClick={() => stop(false)}
        className="rounded-full bg-white/10 p-3"
      >
        <SkipForward size={18} />
      </button>
    </div>
  );
  return (
    <div
      className={"flex w-full flex-col items-center text-white " + (immersive ? "group" : "gap-4 p-5")}
    >
      {!immersive && (
        <div className="flex w-full justify-center gap-1 text-xs">
          {[25, 45, 60, 0].map((v) => (
            <button
              key={v}
              disabled={locked || clock.rest}
              onClick={() => update({ up: !v, focus: v || clock.focus })}
              className={
                "rounded-lg px-3 py-2 " +
                ((v ? clock.focus === v && !clock.up : clock.up) ? "bg-white/20" : "text-white/75")
              }
            >
              {v ? v + " 分" : "正计时"}
            </button>
          ))}
          <button aria-label="计时设置" className="p-2" onClick={openSettings}>
            <SlidersHorizontal size={17} />
          </button>
        </div>
      )}
      <div className={immersive ? "relative py-4" : "relative grid size-[222px] place-items-center"}>
        {!immersive && (
          <svg className="absolute inset-0 -rotate-90" viewBox="0 0 220 220">
            <circle cx="110" cy="110" r="104" fill="none" stroke="#ffffff26" strokeWidth="4" />
            <circle
              cx="110"
              cy="110"
              r="104"
              pathLength="100"
              strokeDasharray="100"
              strokeDashoffset={
                100 * (1 - (stopwatch ? (current % 3600000) / 3600000 : current / limit(clock)))
              }
              fill="none"
              stroke="var(--season-accent)"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </svg>
        )}
        <div className="text-center">
          <p className="text-xs tracking-[.18em] text-white/80">
            第 {clock.round} 轮 · {label}
          </p>
          <div
            className={
              "tabular-nums " +
              (immersive ? "immersive-timer" : "text-[3.25rem] font-extralight tracking-tight")
            }
          >
            {text}
          </div>
          <p className="mx-auto max-w-40 truncate text-xs text-primary">
            {task || (!clock.up && clock.focus + " 分钟") || "自由专注"}
          </p>
        </div>
      </div>
      <div
        data-focus-controls
        className={
          immersive
            ? "flex flex-col gap-3 rounded-3xl bg-black/35 p-4 backdrop-blur-xl transition-opacity hover:opacity-100 focus-within:opacity-100"
            : "space-y-4"
        }
      >
        {controls}
        <div className="flex items-center justify-center gap-4 text-xs text-white/85">
          <button onClick={openSettings}>{task ? "任务与设置" : "关联任务"}</button>
          <button onClick={() => void showPiP()} className="flex items-center gap-1">
            <PictureInPicture size={16} />
            小窗
          </button>
          {immersive && (
            <details>
              <summary className="cursor-pointer">速记</summary>
              <textarea
                className="mt-2 w-44 rounded-xl bg-black/40 p-3"
                aria-label="速记便签"
                maxLength={3000}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  try {
                    localStorage.setItem("room:note:" + userId, e.target.value);
                  } catch {
                    toast.error("便签无法保存");
                  }
                }}
              />
            </details>
          )}
        </div>
      </div>
      <dialog ref={settings} className="study-dialog">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const values: Partial<Clock> = {
              immersiveStart: data.has("immersiveStart"),
              auto: data.has("auto"),
              awake: data.has("awake"),
              warn: data.has("warn"),
              alerts: false,
            };
            if (data.has("alerts")) {
              if ("Notification" in window && (await Notification.requestPermission()) === "granted")
                values.alerts = true;
              else toast.info("通知未获授权，将使用站内提醒");
            }
            if (!locked) {
              Object.assign(values, {
                focus: Number(data.get("focus")),
                short: Number(data.get("short")),
                long: Number(data.get("long")),
                subject: String(data.get("subject")).trim(),
                planId: data.get("planId") || undefined,
                todoId: data.get("todoId") || undefined,
              });
            }
            update(values);
            settings.current?.close();
          }}
          key={JSON.stringify(clock)}
        >
          <h2 className="text-lg font-semibold">本轮专注</h2>
          <fieldset disabled={locked} className="space-y-3 disabled:opacity-60">
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  ["focus", "专注"],
                  ["short", "休息"],
                  ["long", "长休息"],
                ] as const
              ).map(([k, title]) => (
                <label key={k}>
                  {title}（分）
                  <input name={k} type="number" min="1" max="180" required defaultValue={clock[k]} />
                </label>
              ))}
            </div>
            {(
              [
                ["planId", "计划", plans],
                ["todoId", "待办", todos],
              ] as const
            ).map(([k, title, items]) => (
              <label key={k}>
                {title}
                <select name={k} defaultValue={clock[k] ?? ""}>
                  <option value="">不关联</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              科目
              <input name="subject" maxLength={60} defaultValue={clock.subject} />
            </label>
          </fieldset>
          <p className="text-xs text-white/70">
            每四轮长休息一次。正计时最长 12 小时。{locked && "本轮结束后可更改时长和任务。"}
          </p>
          {(
            [
              ["immersiveStart", "开始专注时自动进入沉浸"],
              ["auto", "自动开始下一阶段"],
              ["awake", "专注时保持屏幕常亮"],
              ["alerts", "系统通知"],
              ["warn", "切回页面时提醒分心"],
            ] as const
          ).map(([k, title]) => (
            <label className="flex items-center gap-2" key={k}>
              <input type="checkbox" name={k} defaultChecked={clock[k]} />
              {title}
            </label>
          ))}
          <footer>
            <button type="button" onClick={() => settings.current?.close()}>
              取消
            </button>
            <button className="study-primary">保存设置</button>
          </footer>
        </form>
      </dialog>
      <dialog className="study-dialog" ref={endDialog}>
        <h2>已专注 {earnedMinutes(clock, clock.spent)} 分钟</h2>
        <p className="my-4 text-xs opacity-80">按完整分钟结算，不足一分钟不计入。取消后保持暂停。</p>
        <footer>
          <button onClick={() => endDialog.current?.close()}>取消</button>
          <button onClick={() => finish(false)}>放弃本轮</button>
          <button
            className="study-primary"
            disabled={!earnedMinutes(clock, clock.spent)}
            onClick={() => finish(true)}
          >
            结算并{reset ? "重置" : "结束"}
          </button>
        </footer>
      </dialog>
    </div>
  );
}
