import { getCurrentUser } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { sessionSchema } from "@/lib/study-clock";
import { revalidatePath } from "next/cache";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
  const parsed = sessionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "专注记录格式错误" }, { status: 400 });
  const { sessionId, durationMinutes, subject, planId, todoId, endedAt } = parsed.data;
  const userId = user.id;
  if (parsed.data.owner !== undefined && parsed.data.owner !== userId)
    return Response.json({ error: "登录账号已变更" }, { status: 403 });
  if (endedAt && (endedAt > Date.now() + 60000 || endedAt < Date.now() - 31 * 86400000))
    return Response.json({ code: "OUT_OF_RANGE", error: "结算时间超出范围" }, { status: 400 });
  const existing = await prisma.studyRecord.findFirst({
    where: { userId, checkinId: sessionId },
    select: { id: true },
  });
  if (existing) return Response.json({ ok: true, duplicate: true, recordId: existing.id });
  if (
    (planId &&
      !(await prisma.plan.findFirst({ where: { id: planId, userId }, select: { id: true } }))) ||
    (todoId && !(await prisma.todo.findFirst({ where: { id: todoId, userId }, select: { id: true } })))
  )
    return Response.json({ code: "BINDING_MISSING", error: "关联项目不存在" }, { status: 400 });
  // 旧记录按 checkinId 识别。新增记录使用确定性主键，避免多标签页同时到点重复写入。
  const id = "session:" + userId + ":" + sessionId;
  const { count } = await prisma.studyRecord.createMany({
    skipDuplicates: true,
    data: {
      id,
      userId,
      date: endedAt ? new Date(endedAt) : new Date(),
      totalMinutes: durationMinutes,
      checkinId: sessionId,
      planId,
      todoId,
      subject: subject || null,
    },
  });
  for (const page of ["/statistics", "/profile", "/checkin"]) revalidatePath(page);
  return Response.json({ ok: true, duplicate: !count, recordId: id, durationMinutes });
}
