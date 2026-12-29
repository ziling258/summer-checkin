// ============================================================
// 个人知识库 API
// GET  /api/knowledge/documents          — 列出用户的文档
// POST /api/knowledge/documents          — 上传文件或粘贴文本
// ============================================================

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { processKnowledgeText } from "@/lib/knowledge-upload";

/**
 * 单文件上传上限 10MB。
 * request.formData() 会把整个 body 解析进内存，PDF/DOCX 还要再交给 Python 子进程解析，
 * 没有上限时一个大文件（或 zip 炸弹式的 DOCX）就能把容器打到 OOM。
 */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** multipart 边界与表单字段额外开销，留 64KB 余量 */
const MULTIPART_OVERHEAD = 64 * 1024;

/**
 * 每用户配额：文档篇数 + 总字符数。
 * 单文件 10MB 只挡住了单个请求，不挡「反复传」；这里兜住整体膨胀。
 * 同名文档是覆盖（KnowledgeDoc 上有 userId+sourceName 唯一键），不占新额度。
 */
const MAX_DOCS_PER_USER = Number(process.env.KNOWLEDGE_MAX_DOCS ?? 100);
const MAX_TOTAL_CHARS = Number(process.env.KNOWLEDGE_MAX_CHARS ?? 5_000_000);

/** 返回超限原因；未超限返回 null */
async function checkQuota(
  userId: string,
  sourceName: string,
  incomingChars: number
): Promise<string | null> {
  const [existing, totals] = await Promise.all([
    prisma.knowledgeDoc.findUnique({
      where: { userId_sourceName: { userId, sourceName } },
      select: { content: true },
    }),
    prisma.$queryRaw<Array<{ chars: number; docs: number }>>`
      SELECT COALESCE(SUM(LENGTH(content)), 0)::int AS chars, COUNT(*)::int AS docs
      FROM knowledgedoc WHERE "userId" = ${userId}
    `,
  ]);

  const docCount = Number(totals[0]?.docs ?? 0);
  if (!existing && docCount >= MAX_DOCS_PER_USER) {
    return `知识库文档数已达上限（${MAX_DOCS_PER_USER} 篇），请先删除不用的文档再上传`;
  }

  // 同名覆盖：先扣掉旧正文再算，否则「原样重传」也会被判超限
  const used = Math.max(0, Number(totals[0]?.chars ?? 0) - (existing?.content.length ?? 0));
  if (used + incomingChars > MAX_TOTAL_CHARS) {
    const wan = (n: number) => (n / 10000).toFixed(0);
    return `知识库容量已满（已用 ${wan(used)} 万字 / 上限 ${wan(MAX_TOTAL_CHARS)} 万字），请先删除不用的文档`;
  }

  return null;
}

// ---- GET: 列出用户文档 ----
export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // 按 sourceName 去重，每组取一条
  const rows = await prisma.$queryRawUnsafe<
    Array<{
      sourceName: string;
      sourceType: string;
      chunkCount: number;
      totalChars: number;
      createdAt: string;
    }>
  >(
    `SELECT
       "sourceName",
       "sourceType",
       COUNT(*)::int AS "chunkCount",
       SUM(LENGTH("content"))::int AS "totalChars",
       MAX("createdAt") AS "createdAt"
     FROM documentchunk
     WHERE "userId" = $1
     GROUP BY "sourceName", "sourceType"
     ORDER BY MAX("createdAt") DESC`,
    user.id
  );

  const documents = rows.map((r) => ({
    sourceName: r.sourceName,
    sourceType: r.sourceType,
    chunkCount: r.chunkCount,
    totalChars: r.totalChars,
    createdAt: r.createdAt,
  }));

  return NextResponse.json({ documents });
}

// ---- POST: 上传文档 ----
export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // 先看声明的长度，能在读 body 之前就挡掉（formData 会一次性把 body 读进内存）
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD
  ) {
    return NextResponse.json(
      { error: "文件过大，单个文件上限 10MB" },
      { status: 413 }
    );
  }

  const contentType = request.headers.get("content-type") ?? "";

  // ── 文件上传 ──
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    // 兜底：客户端可以不发 Content-Length（chunked），必须再按实际大小校验一次
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          error: `文件过大（${(file.size / 1024 / 1024).toFixed(1)}MB），单个文件上限 10MB`,
        },
        { status: 413 }
      );
    }

    const fileName = file.name;
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";

    let text: string;
    let sourceType: "text" | "markdown" | "pdf" | "docx" = "text";

    if (ext === "md") {
      text = await file.text();
      sourceType = "markdown";
    } else if (ext === "txt") {
      text = await file.text();
      sourceType = "text";
    } else if (ext === "pdf") {
      // PDF: 尝试用 Python 提取，失败则返回错误
      try {
        text = await extractPdfFromFile(file);
        sourceType = "pdf";
      } catch (err) {
        return NextResponse.json(
          { error: `PDF 文本提取失败: ${errorMessage(err)}` },
          { status: 400 }
        );
      }
    } else if (ext === "docx") {
      // Word: 尝试用 Python 提取，失败则返回错误
      try {
        text = await extractDocxFromFile(file);
        sourceType = "docx";
      } catch (err) {
        return NextResponse.json(
          { error: `Word 文本提取失败: ${errorMessage(err)}` },
          { status: 400 }
        );
      }
    } else {
      return NextResponse.json(
        { error: `不支持的格式: .${ext}，支持 .txt .md .pdf .docx` },
        { status: 400 }
      );
    }

    if (!text || text.trim().length < 10) {
      return NextResponse.json(
        { error: "文档内容太短（至少 10 个字符）" },
        { status: 400 }
      );
    }

    const overQuota = await checkQuota(user.id, fileName, text.length);
    if (overQuota) {
      return NextResponse.json({ error: overQuota }, { status: 413 });
    }

    const result = await processKnowledgeText({
      userId: user.id,
      text,
      sourceName: fileName,
      sourceType,
    });

    return NextResponse.json(result, { status: 201 });
  }

  // ── 文本粘贴 ──
  const body = await request.json().catch(() => null) as {
    text?: string;
    name?: string;
  } | null;
  const text = body?.text?.trim();
  if (!text || text.length < 10) {
    return NextResponse.json(
      { error: "文本太短（至少 10 个字符）" },
      { status: 400 }
    );
  }

  const sourceName = (body?.name?.trim() || "手动输入") + ".txt";
  const overQuota = await checkQuota(user.id, sourceName, text.length);
  if (overQuota) {
    return NextResponse.json({ error: overQuota }, { status: 413 });
  }
  const result = await processKnowledgeText({
    userId: user.id,
    text,
    sourceName,
    sourceType: "text",
  });

  return NextResponse.json(result, { status: 201 });
}

// ---- PDF / Word 提取（Python 脚本）----

/** 把 unknown 形式的异常转成可展示的文案（子进程的 stderr 可能很长，截断到 300 字） */
function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.trim().slice(0, 300) || "未知错误";
}

async function extractViaPython(
  file: File,
  scriptName: string,
  ext: string
): Promise<string> {
  const { exec } = await import("child_process");
  const { writeFile, unlink, readFile } = await import("fs/promises");
  const { randomUUID } = await import("crypto");
  const path = await import("path");
  const os = await import("os");

  const buffer = Buffer.from(await file.arrayBuffer());
  const tmpDir = os.tmpdir();
  const tmpName = `kb-${ext}-${randomUUID()}`;
  const inputPath = path.join(tmpDir, `${tmpName}.${ext}`);
  const txtPath = path.join(tmpDir, `${tmpName}.txt`);

  try {
    await writeFile(inputPath, buffer);

    const scriptPath = path.join(process.cwd(), "scripts", scriptName);
    await new Promise<void>((resolve, reject) => {
      exec(
        `python "${scriptPath}" "${inputPath}" "${txtPath}"`,
        { timeout: 30000 },
        (error, _stdout, stderr) => {
          if (error) {
            reject(
              new Error(stderr || error.message || "text extraction failed")
            );
            return;
          }
          resolve();
        }
      );
    });

    return await readFile(txtPath, "utf-8");
  } finally {
    await unlink(inputPath).catch(() => {});
    await unlink(txtPath).catch(() => {});
  }
}

async function extractPdfFromFile(file: File): Promise<string> {
  return extractViaPython(file, "extract_pdf.py", "pdf");
}

async function extractDocxFromFile(file: File): Promise<string> {
  return extractViaPython(file, "extract_docx.py", "docx");
}
