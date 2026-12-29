import { getCurrentUser } from "@/lib/auth-utils";
import { roomSchema } from "@/lib/room-style";
import { prisma } from "@/lib/prisma";

export async function PUT(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const body = await request.json().catch(() => null);
  if (body?.owner !== undefined && body.owner !== user.id) return new Response(null, { status: 403 });
  const result = roomSchema.safeParse(body);
  if (!result.success) return new Response(null, { status: 400 });
  await prisma.user.update({ where: { id: user.id }, data: { roomStyle: result.data } });
  return Response.json({ ok: true });
}
