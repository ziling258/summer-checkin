"use client";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
} from "react";
import { SpeakerSimpleSlash, SpeakerSimpleHigh, Play, Pause, Wind } from "@phosphor-icons/react";
import { useScene } from "@/context/scene-context";
import { SCENE_COPY, SEASONS, type SceneType } from "@/lib/scene-meta";
import {
  type Volume,
  type Track,
  tracks,
  trackNames,
  safeMix,
  typing,
  playerUrl,
} from "@/lib/room-media";
import { toast } from "sonner";

type Song = SceneType | "auto" | "file";
type Mix = { levels: Volume; song: Song };
function readMix(key: string): Mix {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      levels: safeMix(data.levels ?? data),
      song: SEASONS.includes(data.song) ? data.song : "auto",
    };
  } catch {
    return { levels: safeMix(), song: "auto" };
  }
}
const volumeKey = "summer-checkin:volume";
const Sound = createContext<{
  active: boolean;
  toggle: () => void;
  mix: Mix;
  change: (m: Mix) => void;
  file: File | null;
  choose: (f: File) => void;
  embed: (url: string) => void;
  bell: string;
  setBell: (bell: string) => void;
} | null>(null);

function Channel({ bus, source, level }: { bus: GainNode; source: string | File; level: number }) {
  const gain = useRef<GainNode | null>(null);
  const value = useRef(0);
  useEffect(() => {
    value.current = level / 100;
    if (gain.current) gain.current.gain.setTargetAtTime(level / 100, bus.context.currentTime, 0.07);
  }, [level, bus]);
  useEffect(() => {
    const ctx = bus.context,
      controller = new AbortController();
    const node = ctx.createBufferSource(),
      volume = ctx.createGain();
    volume.gain.value = 0;
    let playing = false;
    async function start() {
      if (source === "brown") {
        const buffer = ctx.createBuffer(1, ctx.sampleRate * 12, ctx.sampleRate);
        const samples = buffer.getChannelData(0);
        let last = 0;
        for (let i = 0; i < samples.length; i++) {
          last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
          samples[i] = last * Math.min(1, i / 1500, (samples.length - i) / 1500);
        }
        node.buffer = buffer;
      } else {
        const data =
          typeof source === "string" ? await fetch(source, { signal: controller.signal }) : source;
        if (data instanceof Response && !data.ok) throw Error();
        node.buffer = await ctx.decodeAudioData(await data.arrayBuffer());
      }
      if (controller.signal.aborted) return;
      gain.current = volume;
      node.loop = true;
      node.connect(volume).connect(bus);
      node.start();
      playing = true;
      volume.gain.setTargetAtTime(value.current, ctx.currentTime, 0.28);
    }
    start().catch(() => {
      if (!controller.signal.aborted) toast.error("音轨加载失败，请检查文件格式或网络");
    });
    return () => {
      controller.abort();
      gain.current = null;
      volume.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      if (playing) node.stop(ctx.currentTime + 0.3);
      node.onended = () => volume.disconnect();
    };
  }, [bus, source]);
  return null;
}
export function SoundProvider({ children }: { children: ReactNode }) {
  const { scene, owner } = useScene();
  const [mix, save] = useState(() => readMix(volumeKey));
  const [file, setFile] = useState<File | null>(null);
  const [bus, setBus] = useState<GainNode | null>(null);
  const [active, setActive] = useState(false);
  const [player, embed] = useState("");
  const [bell, setTone] = useState("轻钟");
  const ctx = useRef<AudioContext | null>(null);
  const change = useCallback((m: Mix) => {
    save(m);
    try {
      localStorage.setItem(volumeKey, JSON.stringify(m));
    } catch {
      /* 本次有效 */
    }
  }, []);
  function setBell(name: string) {
    setTone(name);
    try {
      localStorage.setItem("study-bell", name);
    } catch {
      /* 本次有效 */
    }
  }
  const toggle = useCallback(() => {
    if (active) {
      setActive(false);
      return;
    }
    try {
      const context = (ctx.current ??= new AudioContext());
      void context.resume().catch(() => setActive(false));
      if (!bus) {
        const master = context.createGain();
        master.gain.value = 0;
        const limit = context.createDynamicsCompressor();
        limit.threshold.value = -8;
        master.connect(limit).connect(context.destination);
        setBus(master);
      }
      setActive(true);
    } catch {
      toast.error("浏览器无法开启声音");
    }
  }, [active, bus]);
  useEffect(() => {
    try {
      const name = localStorage.getItem("study-bell");
      if (name) queueMicrotask(() => setTone(name));
    } catch {
      /* 使用默认提示音 */
    }
    return () => {
      void ctx.current?.close();
    };
  }, []);
  useEffect(() => {
    function hot(e: KeyboardEvent) {
      if (
        e.repeat ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        (typing(e.target) && !(e.target instanceof HTMLButtonElement))
      )
        return;
      if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        if (!player || active) toggle();
        embed("");
      }
    }
    function adjust(e: Event) {
      const patch = (e as CustomEvent<Partial<Volume>>).detail;
      change({ ...mix, levels: safeMix({ ...mix.levels, ...patch }) });
    }
    window.addEventListener("keydown", hot);
    window.addEventListener("room:mix", adjust);
    return () => {
      window.removeEventListener("keydown", hot);
      window.removeEventListener("room:mix", adjust);
    };
  }, [toggle, mix, change, active, player]);
  useEffect(() => {
    if (!bus) return;
    const context = ctx.current!;
    let timer: number;
    function ramp() {
      clearTimeout(timer);
      const enabled = active && !document.hidden;
      bus!.gain.setTargetAtTime(
        enabled ? (document.body.dataset.rest === "true" ? 0.24 : 0.8) : 0,
        context.currentTime,
        0.095,
      );
      if (enabled) void context.resume();
      else timer = window.setTimeout(() => void context.suspend(), 460);
    }
    function chime() {
      if (!active || bell === "无") return;
      const tone = context.createOscillator(),
        amp = context.createGain();
      const now = context.currentTime;
      tone.frequency.value = bell === "木鱼" ? 320 : bell === "风铃" ? 880 : 523;
      tone.type = "sine";
      if (bell === "木鱼") tone.frequency.exponentialRampToValueAtTime(170, now + 0.1);
      amp.gain.value = 0;
      amp.gain.linearRampToValueAtTime(0.052, now + 0.024);
      amp.gain.exponentialRampToValueAtTime(0.0001, now + (bell === "木鱼" ? 0.32 : 1.8));
      tone.connect(amp).connect(bus!);
      tone.start();
      tone.stop(now + 2);
    }
    ramp();
    window.addEventListener("room:chime", chime);
    window.addEventListener("room:rest", ramp);
    document.addEventListener("visibilitychange", ramp);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("room:chime", chime);
      window.removeEventListener("room:rest", ramp);
      document.removeEventListener("visibilitychange", ramp);
    };
  }, [active, bus, bell]);
  const song =
    mix.song === "file" && file
      ? file
      : "/seasons/" + (mix.song === "auto" || mix.song === "file" ? scene : mix.song) + ".mp3";
  function source(k: Track) {
    if (k === "music") return song;
    if (k === "air") return "/seasons/" + scene + "-air.mp3";
    if (k === "rain") return "/seasons/summer-air.mp3";
    if (k === "brown") return k;
    return "/mixer/" + k + ".mp3";
  }
  return (
    <Sound.Provider
      value={{
        active,
        toggle,
        change,
        mix,
        file,
        choose: (f) => {
          setFile(f);
          change({ ...mix, song: "file" });
        },
        embed,
        bell,
        setBell,
      }}
    >
      {active &&
        bus &&
        trackNames.map(
          (k) =>
            mix.levels[k] > 0 && <Channel key={k} bus={bus} level={mix.levels[k]} source={source(k)} />,
        )}
      {children}
      {player && (
        <aside
          key={owner}
          className="fixed bottom-4 left-4 z-[90] w-[min(20rem,90vw)] rounded-xl bg-zinc-900 p-3 text-xs text-white shadow-xl"
        >
          <button className="mb-2 w-full text-right" onClick={() => embed("")}>
            关闭外部播放器 ×
          </button>
          <iframe
            className="w-full"
            title="外部音乐播放器"
            src={player}
            allow="encrypted-media; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </aside>
      )}
    </Sound.Provider>
  );
}
export function AmbientSound({
  showLabel = false,
  inNav = false,
}: {
  showLabel?: boolean;
  inNav?: boolean;
}) {
  const sound = useContext(Sound)!;
  const { copy, motion, toggleMotion } = useScene();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { active, toggle, change, mix, file, choose, embed, bell, setBell } = sound;
  const [slot, setSlot] = useState("1");
  const [link, setLink] = useState("");
  const { owner } = useScene();
  const preset = "study:mix:" + owner + ":" + slot;
  const audible = active && trackNames.some((k) => mix.levels[k] > 0);
  const Speaker = audible ? SpeakerSimpleHigh : SpeakerSimpleSlash;

  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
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
      <button
        type="button"
        ref={trigger}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label="声音与动效"
        title="声音与动效"
        className={`flex h-9 items-center justify-center gap-2 rounded-full text-xs transition hover:bg-white/15 ${showLabel ? "border border-white/25 bg-black/20 px-4 backdrop-blur-md" : "w-9"}`}
      >
        <Speaker weight="duotone" className={`size-[18px] ${audible ? "text-primary" : ""}`} />
        {showLabel && (
          <span className="hidden min-[360px]:inline">{audible ? "声音已开" : "声音与动效"}</span>
        )}
      </button>
      {open && (
        <section
          aria-label="四季声音设置"
          className={`absolute top-full mt-3 max-h-[calc(100dvh-6rem)] w-[min(18rem,calc(100vw-3rem))] space-y-5 overflow-auto rounded-2xl border border-white/15 bg-[#151921]/95 p-5 text-left text-sm shadow-xl backdrop-blur-2xl ${inNav ? "-right-24 lg:-right-36" : "right-0"}`}
        >
          <div className="flex items-center justify-between">
            <span className="font-medium tracking-widest">{copy.labelLong}</span>
            <button
              type="button"
              onClick={toggle}
              className="flex items-center gap-1.5 rounded-full bg-[var(--season-accent)] px-3 py-1.5 text-xs font-medium text-[var(--season-ink)]"
            >
              {active ? <Pause weight="fill" /> : <Play weight="fill" />}
              {active ? "关闭声音" : "开启声音"}
            </button>
          </div>
          <div className="space-y-2 text-xs">
            {trackNames.map((k) => (
              <label key={k} className="flex items-center gap-2">
                <span className="w-12">{tracks[k]}</span>
                <input
                  aria-label={tracks[k] + "音量"}
                  className="min-w-0 flex-1 accent-primary"
                  type="range"
                  min="0"
                  max="100"
                  value={mix.levels[k]}
                  onChange={(e) =>
                    change({ ...mix, levels: { ...mix.levels, [k]: e.target.valueAsNumber } })
                  }
                />
                <span className="w-8 text-right tabular-nums">{mix.levels[k]}%</span>
              </label>
            ))}
            <div className="flex justify-between pt-2">
              <select
                aria-label="混音预设"
                className="bg-zinc-800"
                value={slot}
                onChange={(e) => setSlot(e.target.value)}
              >
                {["1", "2", "3"].map((x) => (
                  <option key={x} value={x}>
                    预设 {x}
                  </option>
                ))}
              </select>
              <button
                onClick={() => {
                  try {
                    localStorage.setItem(preset, JSON.stringify(mix));
                    toast.success("已保存混音预设");
                  } catch {
                    toast.error("无法保存预设");
                  }
                }}
              >
                保存
              </button>
              <button
                onClick={() => {
                  if (localStorage.getItem(preset)) change(readMix(preset));
                  else toast.info("请先保存此预设");
                }}
              >
                载入
              </button>
            </div>
          </div>
          <div className="space-y-3 text-xs">
            <label className="flex justify-between">
              配乐
              <select
                aria-label="选择配乐"
                className="max-w-40 bg-zinc-800"
                value={mix.song}
                onChange={(e) => change({ ...mix, song: e.target.value as Song })}
              >
                <option value="auto">跟随季节 · {copy.music}</option>
                {SEASONS.map((s) => (
                  <option key={s} value={s}>
                    {SCENE_COPY[s].music}
                  </option>
                ))}
                {file && <option value="file">{file.name}</option>}
              </select>
            </label>
            <label className="block cursor-pointer text-primary">
              选择本地音频
              <input
                className="sr-only"
                type="file"
                accept="audio/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    if (f.size > 40 * 1024 * 1024) return toast.error("请选择 40 MB 以内的音频");
                    choose(f);
                  }
                }}
              />
            </label>
            <label className="flex justify-between">
              结束提示音
              <select
                aria-label="结束提示音"
                className="bg-zinc-800"
                value={bell}
                onChange={(e) => setBell(e.target.value)}
              >
                {["轻钟", "风铃", "木鱼", "无"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <div className="flex gap-2">
              <input
                aria-label="外部播放器链接"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="B 站 / YouTube / Spotify"
                className="min-w-0 flex-1 rounded border border-white/25 p-2"
              />
              <button
                onClick={() => {
                  const url = playerUrl(link);
                  if (!url) return toast.error("请输入支持的视频或歌单链接");
                  embed(url);
                  setOpen(false);
                }}
              >
                嵌入
              </button>
            </div>
            <p className="opacity-65">M 切换声音并关闭外部播放器。休息时自动降低混音音量。</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={motion}
            onClick={toggleMotion}
            className="flex w-full items-center gap-2 border-t border-white/15 pt-4 text-xs"
          >
            <Wind size={16} /> 背景动效
            <span
              className={`ml-auto flex w-9 rounded-full p-1 ${motion ? "justify-end bg-[var(--season-accent)]" : "bg-white/20"}`}
            >
              <span className={`size-3 rounded-full ${motion ? "bg-black/80" : "bg-white"}`} />
            </span>
          </button>
        </section>
      )}
    </div>
  );
}
