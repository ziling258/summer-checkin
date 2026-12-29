import { getCurrentUser } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { startOfDay, endOfDay } from "date-fns";
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const now = new Date();
  const row = await prisma.checkin.findFirst({
    where: { userId: user.id, checkinDate: { gte: startOfDay(now), lte: endOfDay(now) } },
    select: { id: true },
  });
  return Response.json({ checked: !!row });
}
