export const tracks = {
  air: "环境声",
  music: "背景音乐",
  rain: "细雨",
  thunder: "远雷",
  brook: "溪流",
  fire: "壁炉",
  cafe: "咖啡馆",
  keys: "键盘",
  paper: "翻书",
  brown: "棕噪音",
};
export type Track = keyof typeof tracks;
export const trackNames = Object.keys(tracks) as Track[];
export type Volume = Record<Track, number>;
export function safeMix(input: Partial<Volume> = {}): Volume {
  return Object.fromEntries(
    trackNames.map((k) => {
      const val = input?.[k];
      return [
        k,
        typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= 100
          ? val
          : k === "air"
            ? 18
            : k === "music"
              ? 12
              : 0,
      ];
    }),
  ) as Volume;
}
export function playerUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.replace(/^www\./, "");
    const list = url.searchParams.get("list");
    if (host === "youtube.com" || host === "youtu.be") {
      if (list && /^[\w-]{6,80}$/.test(list))
        return "https://www.youtube-nocookie.com/embed/videoseries?list=" + list;
      const v = host === "youtu.be" ? url.pathname.slice(1) : url.searchParams.get("v");
      if (v && /^[\w-]{11}$/.test(v)) return "https://www.youtube-nocookie.com/embed/" + v;
    }
    const bv = url.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})\/?$/);
    if (host === "bilibili.com" && bv)
      return "https://player.bilibili.com/player.html?autoplay=0&bvid=" + bv[1];
    if (host === "open.spotify.com" && /^\/(track|playlist|album)\/[a-zA-Z0-9]+$/.test(url.pathname))
      return "https://open.spotify.com/embed" + url.pathname;
  } catch {
    return null;
  }
  return null;
}
export function typing(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest("input,textarea,select,button,[contenteditable=true],[role=textbox],dialog[open]")
  );
}
