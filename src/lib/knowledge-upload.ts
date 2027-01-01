// ============================================================
// 知识库上传管道：chunk → embed → store
// 供 API route 调用，不直接暴露给客户端
// ============================================================

import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { splitText, splitMarkdown } from "@/lib/rag/chunk";
import { embedTexts } from "@/lib/rag/client";

interface ProcessOptions {
  userId: string;
  text: string;
  sourceName: string;
  sourceType: "text" | "markdown" | "pdf" | "docx";
}

/**
 * 处理上传文本的完整管道：
 * 1. 按文档类型分片（Markdown 按标题，其他固定大小）
 * 2. 批量生成 embedding
 * 3. 事务写入数据库
 *
 * 返回 { success, sourceName, chunks }
 */
export async function processKnowledgeText(opts: ProcessOptions) {
  const { userId, text, sourceName, sourceType } = opts;

  // 1. Chunk
  const chunks = sourceType === "markdown" ? splitMarkdown(text) : splitText(text);

  if (chunks.length === 0) {
    return { success: false, error: "No content to process", chunks: 0 };
  }

  console.log(`[Knowledge] 分片完成: ${text.length} 字 → ${chunks.length} 个 chunk`);

  // 2. Embed（内部按 10 条一批调用，见 src/lib/rag/client.ts）
  const embeddings = await embedTexts(chunks);
  console.log(`[Knowledge] Embedding 完成: ${embeddings.length} 个向量`);

  // 2.1 维度校验：宁可在入口失败，也不要写入一批无法检索的向量。
  //     曾出现过 SDK 把 base64 当浮点数组解析，写入 128 个全 0 值的脏向量——
  //     上传返回 success，但检索永远 0 分，只有翻数据库才能发现。
  const dim = embeddings[0]?.length ?? 0;
  if (embeddings.length !== chunks.length) throw new Error("分片与向量数量不符，已取消覆盖");
  if (dim === 0) {
    throw new Error("向量化失败：模型返回空向量，请检查 embedding 服务日志");
  }
  const badIndex = embeddings.findIndex((e) => !Array.isArray(e) || e.length !== dim);
  if (badIndex !== -1) {
    throw new Error(
      `向量维度不一致（第 ${badIndex} 条为 ${embeddings[badIndex]?.length ?? 0}，期望 ${dim}），已中止入库`,
    );
  }
  const allZero = embeddings.every((e) => e.every((v) => v === 0));
  if (allZero) {
    throw new Error("向量全部为 0，embedding 服务返回异常，已中止入库");
  }
  console.log(`[Knowledge] 向量维度校验通过: dim=${dim}`);

  // 3. 写库 — 用 raw SQL（embedding 是 Unsupported 字段，Prisma 无法生成 create 方法）
  //    先删同名旧 chunk：重传同名文档时 chunk 数量和内容都会变，不删就会累积两套，
  //    且 chunkIndex 都从 0 开始，检索时同一条内容会以不同分数重复出现。
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${sourceName}))`;
      await tx.documentChunk.deleteMany({ where: { userId, sourceName } });
      await Promise.all([
        ...chunks.map((content, i) =>
          tx.$executeRawUnsafe(
            `INSERT INTO documentchunk (id, "userId", "sourceName", "sourceType", "chunkIndex", content, embedding, "createdAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
            randomUUID(),
            userId,
            sourceName,
            sourceType,
            i,
            content,
            JSON.stringify(embeddings[i]),
            new Date(),
          ),
        ),
      ]);

      // 4. 存原文（查看时直接展示，不做切片反推；旧数据无此行则回退切片拼接）
      await tx.knowledgeDoc.upsert({
        where: { userId_sourceName: { userId, sourceName } },
        update: { sourceType, content: text, createdAt: new Date() },
        create: { userId, sourceName, sourceType, content: text },
      });
    },
    { timeout: 30000 },
  );

  console.log(`[Knowledge] ✅ 已存储: user=${userId} "${sourceName}" (${chunks.length} chunks)`);

  return { success: true, sourceName, chunks: chunks.length };
}
