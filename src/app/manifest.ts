import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "四季自习室 · Summer Checkin",
    short_name: "四季自习室",
    description: "在四季山湖间，安静学习。",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#132822",
    theme_color: "#193c34",
    lang: "zh-CN",
    icons: [192, 512].map((size) => ({
      src: "/study-" + size + ".png",
      sizes: size + "x" + size,
      type: "image/png",
    })),
    shortcuts: [
      { name: "今日打卡", url: "/checkin" },
      { name: "阅读", url: "/docs" },
    ],
  };
}
