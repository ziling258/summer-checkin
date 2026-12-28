"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { MusicNotes, Waves, SpeakerSimpleSlash, SpeakerSimpleHigh, Play, Pause, Wind } from "@phosphor-icons/react";
import { useScene } from "@/context/scene-context";

type Volume = { air: number; music: number };
const defaults: Volume = { air: 18, music: 12 };
const volumeKey = "summer-checkin:volume";
type Playback = "off" | "loading" | "playing" | "error";

function readVolume(): Volume {
  try {
    const saved = JSON.parse(localStorage.getItem(volumeKey) || "{}");
    const valid = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100;
    if (valid(saved.air) && valid(saved.music)) return { air: saved.air, music: saved.music };
  } catch { /* 本地偏好不可用时，使用低音量 */ }
  return defaults;
}

const Sound = createContext<{
  status: Playback;
  volume: Volume;
  toggle: () => void;
  change: (key: keyof Volume, value: number) => void;
} | null>(null);

// 多处控制面板共享一次播放。只有用户主动打开声音时才建立音频上下文和下载音轨。
export function SoundProvider({ children }: { children: ReactNode }) {
  const { scene } = useScene();
  const [volume, setVolume] = useState(readVolume);
  const [status, setStatus] = useState<Playback>("off");
  const enabled = status === "loading" || status === "playing";
  const context = useRef<AudioContext | null>(null);
  const gains = useRef<Partial<Record<keyof Volume, GainNode>>>({});
  const levels = useRef(volume);

  function change(key: keyof Volume, value: number) {
    const next = { ...volume, [key]: value };
    setVolume(next);
    try { localStorage.setItem(volumeKey, JSON.stringify(next)); } catch { /* 本次有效 */ }
  }

  function toggle() {
    if (enabled) { setStatus("off"); return; }
    try {
      const ctx = context.current ??= new AudioContext();
      void ctx.resume().catch(() => setStatus("error"));
      setStatus("loading");
    } catch { setStatus("error"); }
  }

  useEffect(() => {
    levels.current = volume;
    for (const key of ["air", "music"] as const) {
      const node = gains.current[key];
      if (node) node.gain.setTargetAtTime(volume[key] / 100, node.context.currentTime, .065);
    }
  }, [volume]);

  useEffect(() => {
    const ctx = context.current;
    if (!ctx) return;
    if (!enabled) {
      // 淡出后释放混音线程，短时间内重新开启则取消挂起。
      const timer = window.setTimeout(() => { void ctx.suspend(); }, 380);
      return () => window.clearTimeout(timer);
    }
    const controller = new AbortController();
    const tracks: AudioBufferSourceNode[] = [];
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    const signal = controller.signal;
    const ramp = (target: number, seconds: number) => {
      master.gain.setTargetAtTime(target, ctx.currentTime, seconds);
    };
    async function load(key: keyof Volume) {
      const response = await fetch(`/seasons/${scene}${key === "air" ? "-air" : ""}.mp3`, { signal });
      if (!response.ok) throw new Error("音轨加载失败");
      const buffer = await ctx!.decodeAudioData(await response.arrayBuffer());
      if (signal.aborted) return;
      const source = ctx!.createBufferSource();
      const channel = ctx!.createGain();
      gains.current[key] = channel;
      channel.gain.value = levels.current[key] / 100;
      source.buffer = buffer;
      source.loop = true;
      source.connect(channel).connect(master);
      tracks.push(source);
    }
    Promise.all([load("air"), load("music")]).then(() => {
      if (signal.aborted) return;
      tracks.forEach((source) => source.start());
      if (!document.hidden) ramp(1, .52);
      setStatus("playing");
    }).catch(() => {
      if (!signal.aborted) setStatus("error");
    });

    function visibility() {
      if (document.hidden) {
        master.gain.cancelScheduledValues(ctx!.currentTime);
        master.gain.value = 0;
        void ctx!.suspend();
      } else {
        void ctx!.resume().then(() => {
          if (!signal.aborted && !document.hidden) ramp(1, .48);
        }).catch(() => { if (!signal.aborted) setStatus("error"); });
      }
    }
    document.addEventListener("visibilitychange", visibility);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", visibility);
      gains.current = {};
      ramp(0, .055);
      for (const track of tracks) track.stop(ctx.currentTime + .32);
      window.setTimeout(() => master.disconnect(), 360);
    };
  }, [enabled, scene]);

  useEffect(() => () => { void context.current?.close(); }, []);
  return <Sound.Provider value={{ status, volume, toggle, change }}>{children}</Sound.Provider>;
}

export function AmbientSound({ showLabel = false, inNav = false }: { showLabel?: boolean; inNav?: boolean }) {
  const sound = useContext(Sound)!;
  const { copy, motion, toggleMotion } = useScene();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { status, volume, toggle, change } = sound;
  const active = status === "playing" || status === "loading";
  const audible = active && (volume.air > 0 || volume.music > 0);
  const Speaker = audible ? SpeakerSimpleHigh : SpeakerSimpleSlash;

  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div ref={root} className="relative z-50 shrink-0 text-white">
      <button type="button" ref={trigger} onClick={() => setOpen(!open)} aria-expanded={open}
        aria-label="声音与动效" title="声音与动效"
        className={`flex h-9 items-center justify-center gap-2 rounded-full text-xs transition hover:bg-white/15 ${showLabel ? "border border-white/25 bg-black/20 px-4 backdrop-blur-md" : "w-9"}`}>
        <Speaker weight="duotone" className={`size-[18px] ${audible ? "text-primary" : ""}`} />
        {showLabel && <span className="hidden min-[360px]:inline">{audible ? "声音已开" : "声音与动效"}</span>}
      </button>
      {open && (
        <section aria-label="四季声音设置" className={`absolute top-full mt-3 max-h-[calc(100dvh-6rem)] w-[min(18rem,calc(100vw-3rem))] space-y-5 overflow-auto rounded-2xl border border-white/15 bg-[#151921]/95 p-5 text-left text-sm shadow-xl backdrop-blur-2xl ${inNav ? "-right-24 lg:-right-36" : "right-0"}`}>
          <div className="flex items-center justify-between">
            <span className="font-medium tracking-widest">{copy.labelLong}</span>
            <button type="button" onClick={toggle} className="flex items-center gap-1.5 rounded-full bg-[var(--season-accent)] px-3 py-1.5 text-xs font-medium text-[var(--season-ink)]">
              {active ? <Pause weight="fill" /> : <Play weight="fill" />}
              {active ? "关闭声音" : "开启声音"}
            </button>
          </div>
          {status === "loading" && <p role="status" className="text-xs">正在加载声音…</p>}
          {status === "error" && <p role="alert" className="text-xs">声音加载失败，请重新开启。</p>}
          {(["air", "music"] as const).map((key) => (
            <label className="block" key={key}>
              <span className="mb-1 flex items-center gap-2 text-xs">
                {key === "air" ? <Waves /> : <MusicNotes />}
                {key === "air" ? "环境声" : "背景音乐"}
                <span className="text-white/60">{key === "air" ? copy.ambience : copy.music}</span>
                <span className="ml-auto tabular-nums">{volume[key]}%</span>
              </span>
              <input type="range" min="0" max="100" value={volume[key]}
                aria-label={key === "air" ? "环境声音量" : "背景音乐音量"}
                className="block h-5 w-full cursor-pointer accent-[var(--season-accent)]"
                onChange={(e) => change(key, Number(e.target.value))} />
            </label>
          ))}
          <button type="button" role="switch" aria-checked={motion} onClick={toggleMotion}
            className="flex w-full items-center gap-2 border-t border-white/15 pt-4 text-xs">
            <Wind size={16} /> 背景动效
            <span className={`ml-auto flex w-9 rounded-full p-1 ${motion ? "justify-end bg-[var(--season-accent)]" : "bg-white/20"}`}>
              <span className={`size-3 rounded-full ${motion ? "bg-black/80" : "bg-white"}`} />
            </span>
          </button>
        </section>
      )}
    </div>
  );
}
