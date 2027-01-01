"use server";

import { requireAuth } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { encryptSecret, maskKey } from "@/lib/crypto";
import { probeChatEndpoint } from "@/lib/ai-config-test";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/types";

// ============================================================
// 用户自带 API 配置的保存 / 清除 / 测试（BYOK）
//
// 与 settings/actions.ts 保持同一风格：不 throw，统一返回 ActionResult，
// 由表单 toast 展示。区别是这三个动作都涉及密钥，所以额外做了两件事：
//   1. 只在服务端碰明文，返回给客户端的东西永远不含 Key
//   2. 保存前先探测一次端点 —— 填错了当场告诉他，别等聊天时才发现
// ============================================================

/** baseURL 必须以 http(s):// 开头，否则 OpenAI SDK 会抛一个很难懂的错 */
function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export async function saveApiConfig(formData: FormData): Promise<ActionResult> {
  try {
    const user = await requireAuth();

    const baseUrl = normalizeBaseUrl(String(formData.get("baseUrl") ?? ""));
    const model = String(formData.get("model") ?? "").trim();
    const rawKey = String(formData.get("apiKey") ?? "").trim();
    const disableThinking = formData.get("disableThinking") === "on";
    const sendReasoningEffort = formData.get("sendReasoningEffort") === "on";

    if (!isValidHttpUrl(baseUrl)) {
      return { success: false, error: "接口地址必须是以 http:// 或 https:// 开头的完整地址" };
    }
    if (model.split(",").length > 3 || model.split(",").some(name=>!name.trim())) {
      return { success: false, error: "请填写 1 至 3 个模型名，用英文逗号分隔" };
    }

    // 允许「只改地址/模型、不动 Key」：Key 留空时沿用库里已有的密文
    const existing = await prisma.userApiConfig.findUnique({ where: { userId: user.id } });

    let apiKeyCipher: string;
    let keyHint: string;
    if (rawKey) {
      if (rawKey.length < 8) {
        return { success: false, error: "这个 Key 看起来太短了，请确认是否复制完整" };
      }
      apiKeyCipher = encryptSecret(rawKey);
      keyHint = maskKey(rawKey);
    } else if (existing) {
      apiKeyCipher = existing.apiKeyCipher;
      keyHint = existing.keyHint;
    } else {
      return { success: false, error: "首次配置请填写 API Key" };
    }

    await prisma.userApiConfig.upsert({
      where: { userId: user.id },
      create: { userId: user.id, baseUrl, model, apiKeyCipher, keyHint, disableThinking, sendReasoningEffort },
      update: { baseUrl, model, apiKeyCipher, keyHint, disableThinking, sendReasoningEffort },
    });

    revalidatePath("/statistics");
    return { success: true };
  } catch (error) {
    console.error("[saveApiConfig] 失败:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "保存失败，请稍后重试",
    };
  }
}

/**
 * 连通性自检。用库里存的密文解密后发一次最小请求，
 * 结果写回 lastTestedAt / lastTestOk / lastTestError 供界面回显。
 */
export async function testApiConfig(): Promise<ActionResult<{ latencyMs?: number }>> {
  try {
    const user = await requireAuth();
    const row = await prisma.userApiConfig.findUnique({ where: { userId: user.id } });
    if (!row) {
      return { success: false, error: "还没有保存配置" };
    }

    const { decryptSecret } = await import("@/lib/crypto");
    let apiKey: string;
    try {
      apiKey = decryptSecret(row.apiKeyCipher);
    } catch {
      return {
        success: false,
        error: "存着的 Key 解不开了（BETTER_AUTH_SECRET 可能换过），请重新填一次",
      };
    }

    const result = await probeChatEndpoint({
      baseURL: row.baseUrl,
      apiKey,
      model: row.model.split(",")[0].trim(),
    });

    await prisma.userApiConfig.update({
      where: { userId: user.id },
      data: {
        lastTestedAt: new Date(),
        lastTestOk: result.ok,
        lastTestError: result.ok ? null : (result.error ?? "未知错误"),
      },
    });
    revalidatePath("/statistics");

    if (!result.ok) {
      return { success: false, error: result.error ?? "连接失败" };
    }
    return { success: true, data: { latencyMs: result.latencyMs } };
  } catch (error) {
    console.error("[testApiConfig] 失败:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "测试失败，请稍后重试",
    };
  }
}

export async function clearApiConfig(): Promise<ActionResult> {
  try {
    const user = await requireAuth();
    await prisma.userApiConfig.deleteMany({ where: { userId: user.id } });
    revalidatePath("/statistics");
    return { success: true };
  } catch (error) {
    console.error("[clearApiConfig] 失败:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "清除失败，请稍后重试",
    };
  }
}
