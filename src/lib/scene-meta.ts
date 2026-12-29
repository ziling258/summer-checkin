export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type SceneType = (typeof SEASONS)[number];
export const DEFAULT_SCENE: SceneType = "spring";
export const SCENE_STORAGE_KEY = "summer-checkin-scene";

export function isSeason(value: unknown): value is SceneType {
  return SEASONS.some((season) => season === value);
}

// 兼容已有用户在旧版保存的场景。
export function asSceneType(value: unknown): SceneType {
  if (isSeason(value)) return value;
  if (value === "rain") return "summer";
  if (value === "snow") return "winter";
  if (value === "cloud") return "autumn";
  return DEFAULT_SCENE;
}

function season(id: SceneType, name: string, landscape: string, ambience: string,
  music: string, slogan: string, primary: string, primaryFg: string) {
  return {
    id, ambience, music, primary, primaryFg,
    image: `/seasons/${id}.webp`,
    thumb: `/seasons/${id}-small.webp`,
    labelShort: name,
    labelLong: landscape,
    roomTitle: `${landscape}自习室`,
    roomSlogan: slogan,
    explorerTitle: `${name}伴读`,
    explorerSubtitle: "你的学习智能体",
    explorerButtonLabel: `打开${name}伴读`,
    footprintLabel: "足迹",
    footprintHeading: `${name}足迹`,
    visitButtonLabel: "今日打卡",
    visitSuccessToast: `已在${landscape}留下今天的足迹`,
    visitRecordText: `到访${landscape}`,
    sceneHint: `${ambience} · ${music}`,
  };
}

export type SceneCopy = ReturnType<typeof season>;

export const SCENE_COPY: Record<SceneType, SceneCopy> = {
  spring: season("spring", "春日", "春樱溪畔", "溪水与鸟鸣", "轻柔钢琴", "山樱初开，从今天的第一页开始。", "#ffd1d7", "#351f29"),
  summer: season("summer", "夏日", "夏雨青湖", "林间细雨", "柔和电钢琴", "雨落在湖面，慢慢读完这一章。", "#a6ebd0", "#092920"),
  autumn: season("autumn", "秋日", "秋枫晚照", "风吹落叶", "木吉他", "趁着最后一抹晚霞，整理今天的收获。", "#ffd19a", "#351e0e"),
  winter: season("winter", "冬日", "冬雪松林", "松间微风", "钢琴与弦乐", "窗外雪落，留一盏灯给自己。", "#c4e2ff", "#142839"),
};

export function getSceneCopy(scene: SceneType): SceneCopy {
  return SCENE_COPY[scene];
}
