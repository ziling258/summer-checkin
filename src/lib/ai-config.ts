import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";

// ============================================================
// 用户 API 配置的读取层（BYOK）
//
// 改造前：模型池从 process.env 读 DEEPSEEK_API_KEY / ALIYUN_API_KEY，
// 所有访问者共用部署方的一份额度。现在改成每个用户填自己的端点。
//
// 这一层只做三件事：
//   1. 按 userId 取配置并解密
//   2. 把「没配 / 解不开」归一成 null，让上层用统一的方式提示
//   3. 不缓存明文 key（每次解密，成本是一次 sha256 + AES，可忽略）
// ============================================================

/** 解密后的连接信息。apiKey 是明文，只在本进程内存里短暂存在，绝不返回给客户端。 */
export interface ChatConnection {
  baseURL: string;
  apiKey: string;
  /** 模型名，原样传给服务端 */
  model: string;
  alternatives?: string[];
  /** true = 轻量任务发送 `thinking:{type:"disabled"}`（只有 DeepSeek 系认） */
  disableThinking: boolean;
  /** true = 复杂任务发送 `reasoning_effort:"high"`（非推理模型收到会 400） */
  sendReasoningEffort: boolean;
}

/** 界面上展示的配置概况（不含明文，也不含完整密文） */
export interface ApiConfigSummary {
  configured: boolean;
  baseUrl?: string;
  model?: string;
  keyHint?: string;
  disableThinking?: boolean;
  sendReasoningEffort?: boolean;
  lastTestedAt?: Date | null;
  lastTestOk?: boolean | null;
  lastTestError?: string | null;
}

/**
 * 取用户配置并解密。没配或解不开都返回 null。
 *
 * 解不开（比如 BETTER_AUTH_SECRET 轮换过）时必须当「没配」处理，
 * 而不是回退到某个默认 key —— 静默用别人的 key 比直接报错危险得多。
 */
export async function getChatConnection(userId: string): Promise<ChatConnection | null> {
  const row = await prisma.userApiConfig.findUnique({ where: { userId } });
  if (!row) return null;

  let apiKey: string;
  try {
    apiKey = decryptSecret(row.apiKeyCipher);
  } catch (err) {
    console.error(`[ai-config] 用户 ${userId} 的 API Key 解密失败（AUTH_SECRET 是否更换过？）:`, err);
    return null;
  }
  if (!apiKey.trim()) return null;

  return {
    baseURL: row.baseUrl.replace(/\/+$/, ""),
    apiKey,
    model: row.model.split(",")[0].trim(),
    alternatives: row.model.split(",").slice(1,3).map(name=>name.trim()).filter(Boolean),
    disableThinking: row.disableThinking,
    sendReasoningEffort: row.sendReasoningEffort,
  };
}

/** 取配置概况（给设置页回显用，不含任何密钥材料） */
export async function getApiConfigSummary(userId: string): Promise<ApiConfigSummary> {
  const row = await prisma.userApiConfig.findUnique({ where: { userId } });
  if (!row) return { configured: false };
  return {
    configured: true,
    baseUrl: row.baseUrl,
    model: row.model,
    keyHint: row.keyHint,
    disableThinking: row.disableThinking,
    sendReasoningEffort: row.sendReasoningEffort,
    lastTestedAt: row.lastTestedAt,
    lastTestOk: row.lastTestOk,
    lastTestError: row.lastTestError,
  };
}

/** 用户是否已配置好可用的端点（用于「要不要提示去设置」的判断） */
export async function hasChatConfig(userId: string): Promise<boolean> {
  const row = await prisma.userApiConfig.findUnique({
    where: { userId },
    select: { userId: true },
  });
  return row !== null;
}
