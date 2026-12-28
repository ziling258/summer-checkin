import type { Metadata } from "next";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { SoundProvider } from "@/components/dashboard/ambient-sound";
import { BackgroundVideo } from "@/components/layout/background-video";
import { SceneOverlay } from "@/components/layout/scene-overlay";
import { SceneProvider } from "@/context/scene-context";
import "./globals.css";

export const metadata: Metadata = {
  title: "Summer Checkin AI - 智能学习打卡平台",
  description: "记录假期学习之旅，用打卡、计划、数据与 AI 建立稳定的成长节奏。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      className="h-full antialiased"
      // SSR 兜底：先给个默认场景，避免首帧闪白（SceneProvider 挂载后会用 localStorage 值覆盖）
      data-scene="spring"
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <SceneProvider>
          <BackgroundVideo />
          <SceneOverlay />

          <ThemeProvider
            attribute="class"
            defaultTheme="dark"
            enableSystem
            disableTransitionOnChange
          >
            <div className="relative z-10 flex flex-1 flex-col">
              <SoundProvider>{children}</SoundProvider>
            </div>
            <Toaster closeButton />
          </ThemeProvider>
        </SceneProvider>
      </body>
    </html>
  );
}
