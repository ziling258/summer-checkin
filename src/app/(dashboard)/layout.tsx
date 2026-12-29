import { RoomShortcuts } from "@/components/layout/room-shortcuts";
import { RoomSync } from "@/context/scene-context";
import { prisma } from "@/lib/prisma";
// ============================================================
// Day 11: requireAuth() 强制鉴权 — 未登录用户自动跳转 /login
// ============================================================
import { requireAuth } from "@/lib/auth-utils";
import { TopNav } from "@/components/layout/top-nav";
import { DailyAgentCheck } from "@/components/dashboard/daily-agent-check";
import { AgentOrb } from "@/components/agent/agent-orb";
import { OnboardingProvider } from "@/components/onboarding/onboarding-provider";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAuth();

  const profile = await prisma.user.findUnique({ where: { id: user.id }, select: { roomStyle: true } });
  return (
    <div className="scenic-shell relative flex min-h-[100dvh] flex-col">
      <OnboardingProvider userId={user.id}>
        <RoomSync owner={user.id} value={profile?.roomStyle} />
        <RoomShortcuts owner={user.id} />
        <TopNav user={user} />
        <main className="relative flex flex-1 flex-col px-0 py-0">{children}</main>
        <DailyAgentCheck userId={user.id} />
        <AgentOrb />
      </OnboardingProvider>
    </div>
  );
}
