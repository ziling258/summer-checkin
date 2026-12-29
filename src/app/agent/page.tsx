import { hasChatConfig } from "@/lib/ai-config";
import { RoomSync } from "@/context/scene-context";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-utils";
import { RainforestExplorer } from "@/components/agent/rainforest-explorer";

// 智能体独立全屏页面：不在 (dashboard) 布局下 → 无顶部导航、无悬浮球；根布局提供背景视频。
// ?new=1（从「新建计划」跳转）→ 初始即进入计划构建模式。
export default async function AgentPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const user = await requireAuth();
  const profile = await prisma.user.findUnique({ where: { id: user.id }, select: { roomStyle: true } });
  const { new: isNew } = await searchParams;
  return (
    <>
      <RoomSync owner={user.id} value={profile?.roomStyle} />
      <RainforestExplorer
        userId={user.id}
        configured={await hasChatConfig(user.id)}
        initialPlanner={isNew === "1"}
      />
    </>
  );
}
