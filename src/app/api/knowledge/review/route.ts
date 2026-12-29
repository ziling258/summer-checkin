import { getCurrentUser } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { reviewCards } from "@/lib/review-cards";
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const sourceName = new URL(req.url).searchParams.get("source");
  if (!sourceName) return new Response(null, { status: 400 });
  const where = { userId: user.id, sourceName };
  const original = await prisma.knowledgeDoc.findUnique({
    where: { userId_sourceName: where },
    select: { content: true },
  });
  const text =
    original?.content ??
    (
      await prisma.documentChunk.findMany({
        where,
        orderBy: { chunkIndex: "asc" },
        take: 40,
        select: { content: true },
      })
    )
      .map((x) => x.content)
      .join("\n");
  return Response.json(
    { cards: reviewCards(text.slice(0, 80000)) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
