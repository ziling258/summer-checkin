import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-utils";
import { RainforestFocusRoom } from "@/components/focus-room/rainforest-focus-room";

export default async function DashboardPage() {
  const user = await requireAuth();

  const plans = await prisma.plan.findMany({
    where: { userId: user.id, status: "active" },
    select: { id: true, name: true },
    orderBy: { updatedAt: "desc" },
  });
  return (
    <RainforestFocusRoom
      key={user.id}
      userId={user.id}
      plans={plans.map((p) => ({ id: p.id, title: p.name }))}
    />
  );
}
