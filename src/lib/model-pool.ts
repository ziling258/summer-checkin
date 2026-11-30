import OpenAI from "openai";
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, toTextStream, type LanguageModel } from "ai";
import { assertInteractiveUsageAllowed, recordUsage } from "@/lib/usage";

// ============================================================
// 模型池（Model Pool）
//
// 背景：阿里云百炼每个模型独立 100 万 token 免费额度（仅华北2北京生效），
// 免费额度耗尽返回 403 AllocationQuota.FreeTierOnly，需要自动降级到池内下一个模型。
// model 必须传「完整原始模型字符串」，禁止简写（简写会调用 latest 版本，扣另一套额度）。
//
// 分档：
// - LOW  ：聊天室 / 标题生成 / 记忆提取 / 计划拆分 —— deepseek-chat 优先，降级 agnes flash、阿里云 flash。
// - HIGH ：agent / 文档 studio / 后台规划 —— deepseek-chat 优先（reasoner 次位），降级 agnes、阿里云。
//
// 候选链的过滤规则是「provider 的 key 真的可用」，不是「key 非空」——
// 从 .env.example 复制来的 sk-your-api-key 这类占位符会被跳过，避免拿它去真调一轮。
// 每个 provider 的 key 缺失时其模型自动退出候选链，因此换供应商只需改 .env，不动代码。
// ============================================================

export type ModelProvider = "agnes" | "aliyun" | "deepseek" | "local";
export type ModelTier = "low" | "high";
export type ModelType =
  | "general"
  | "reasoning"
  | "code"
  | "math"
  | "vl"
  | "ocr"
  | "translate"
  | "special"
  | "embedding";

export interface ModelEntry {
  /** 完整原始模型字符串，调用时原样传递，禁止简写 */
  modelName: string;
  displayName: string;
  provider: ModelProvider;
  modelType: ModelType;
  /** 思考类模型（带 -thinking / deepseek-r1 / qvq），需 enable_thinking */
  thinking?: boolean;
  tier: ModelTier;
  /** 免费额度到期（元信息，不参与逻辑；实际以 403 为准） */
  freeQuotaEnd?: string;
  /** 免费额度已用完（人工标记，见「阿里云大语言模型.txt」额度盘点；调用前直接跳过，不再试 403） */
  exhausted?: boolean;
}

const PROVIDER_CONFIG: Record<ModelProvider, { baseURL: string; apiKey: string }> = {
  deepseek: {
    baseURL: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com/v1",
    apiKey: process.env.DEEPSEEK_API_KEY ?? "",
  },
  agnes: {
    baseURL:
      process.env.AGNES_BASE_URL ??
      process.env.DASHSCOPE_BASE_URL ??
      "https://api.agnes-ai.cn/v1",
    apiKey: process.env.AGNES_API_KEY || process.env.DASHSCOPE_API_KEY || "",
  },
  aliyun: {
    baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    // 现有项目里 EMBEDDING_API_KEY 就是阿里百炼 key（知识库 embedding 一直在用），可复用。
    // 注意用 || 而不是 ??：.env 里 ALIYUN_API_KEY= 是空字符串，?? 只挡 null/undefined，
    // 会让空串"胜出"、把后面有效的 EMBEDDING_API_KEY 顶掉，最终 provider 无 key 被整链跳过。
    apiKey: process.env.ALIYUN_API_KEY || process.env.EMBEDDING_API_KEY || "",
  },
  // 本地 embedding 容器（src/lib/rag/embedding_service），OpenAI 兼容、无需 key。
  // apiKey 只在 SDK 构造时必须非空，服务端不校验。
  local: {
    baseURL: process.env.LOCAL_EMBEDDING_BASE_URL || "http://embedding:8765/v1",
    apiKey: "local-embedding-no-auth",
  },
};

/** 无需 API key 的 provider（本地服务） */
const NO_KEY_PROVIDERS: ReadonlySet<ModelProvider> = new Set<ModelProvider>(["local"]);

/**
 * key 是否「真的配置了」。
 *
 * 只判非空是不够的：`.env` 从模板复制而来时，值可能是 `sk-your-api-key` 这类占位符，
 * 非空但必然 401。这类 key 会让模型池拿它去真调一轮（agnes 域名不可达时还要等
 * TCP 超时），既拖慢首字又污染日志。这里按长度 + 占位特征提前排掉，
 * 让候选链只包含「有可能成功」的模型。
 */
function isKeyConfigured(key: string | undefined): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  // 真实 key 均在 30 字符以上；过短的必然是占位符
  if (trimmed.length < 20) return false;
  if (/your[-_ ]?api[-_ ]?key|placeholder|change[-_ ]?me|^sk-x+$|xxxx/i.test(trimmed)) {
    return false;
  }
  return true;
}

// ── HIGH 档（agent / 文档 studio / 后台规划）：agnes 免费优先，不可用/额度耗尽降级阿里云 ──
const HIGH_CHAIN: ModelEntry[] = [
  // DeepSeek：当前唯一实测可用的凭据（deepseek-chat / deepseek-reasoner 均返回 200）。
  // 首位放 chat 而非 reasoner —— reasoner 的思考内容在 reasoning_content 字段，
  // 流式下 content 可能为空，放在前面会让"首字很快但正文空白"。
  { modelName: "deepseek-chat", displayName: "DeepSeek Chat", provider: "deepseek", modelType: "general", tier: "high" },
  { modelName: "deepseek-reasoner", displayName: "DeepSeek Reasoner", provider: "deepseek", modelType: "reasoning", tier: "high" },

  // 免费优先（agnes）
  { modelName: "agnes-2.5-flash", displayName: "Agnes 2.5 Flash", provider: "agnes", modelType: "general", tier: "high" },

  // 阿里云百炼：每个快照独立免费额度，按强度从高到低排队，403 后自动降级下一个
  { modelName: "qwen3.8-max", displayName: "通义千问 3.8 Max", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },
  { modelName: "qwen3.7-max-preview", displayName: "通义千问 3.7 Max Preview", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },
  { modelName: "qwen3.7-max-2026-05-20", displayName: "通义千问 3.7 Max (05-20)", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },
  { modelName: "qwen3.6-max-preview", displayName: "通义千问 3.6 Max Preview", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },
  { modelName: "deepseek-v3.1", displayName: "DeepSeek V3.1", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },
  { modelName: "glm-5.2", displayName: "GLM-5.2", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },
  { modelName: "kimi-k2.6", displayName: "Kimi K2.6", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },
  { modelName: "qwen3.6-plus", displayName: "通义千问 3.6 Plus", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },
  { modelName: "qwen3.5-plus-2026-02-15", displayName: "通义千问 3.5 Plus", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07" },

  // 已用完（免费额度耗尽，403 后不再恢复；保留记录便于查账，exhausted=true 直接跳过）
  { modelName: "qwen3.7-max-2026-06-08", displayName: "通义千问 3.7 Max", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07", exhausted: true },
  { modelName: "deepseek-v4-pro-0813", displayName: "DeepSeek V4 Pro", provider: "aliyun", modelType: "general", thinking: true, tier: "high", freeQuotaEnd: "2026-11-07", exhausted: true },
  { modelName: "qwen3-max-2026-01-23", displayName: "通义千问 3 Max", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07", exhausted: true },
  { modelName: "qwen3.7-plus-2026-05-26", displayName: "通义千问 3.7 Plus", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07", exhausted: true },
  { modelName: "deepseek-v3.2", displayName: "DeepSeek V3.2", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07", exhausted: true },
  { modelName: "qwen3.5-plus-2026-04-20", displayName: "通义千问 3.5 Plus", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07", exhausted: true },
  { modelName: "qwen-plus-2025-12-01", displayName: "通义千问 Plus", provider: "aliyun", modelType: "general", tier: "high", freeQuotaEnd: "2026-11-07", exhausted: true },
];

// ── LOW 档（聊天室/标题/记忆/拆任务）：agnes 免费优先，额度用完降级阿里云 flash ──
const LOW_CHAIN: ModelEntry[] = [
  // DeepSeek：LOW 档只用 chat，便宜且延迟稳定
  { modelName: "deepseek-chat", displayName: "DeepSeek Chat", provider: "deepseek", modelType: "general", tier: "low" },
  { modelName: "agnes-2.5-flash", displayName: "Agnes 2.5 Flash", provider: "agnes", modelType: "general", tier: "low" },
  { modelName: "qwen-flash-2025-07-28", displayName: "通义千问 Flash", provider: "aliyun", modelType: "general", tier: "low", freeQuotaEnd: "2026-11-07" },
  { modelName: "qwen3.7-flash-2026-07-15", displayName: "通义千问 3.7 Flash", provider: "aliyun", modelType: "general", tier: "low", freeQuotaEnd: "2026-11-07" },
  { modelName: "qwen3.6-flash", displayName: "通义千问 3.6 Flash", provider: "aliyun", modelType: "general", tier: "low", freeQuotaEnd: "2026-11-07" },
  { modelName: "qwen-turbo", displayName: "通义千问 Turbo", provider: "aliyun", modelType: "general", tier: "low", freeQuotaEnd: "2026-11-07" },
];

// ── Embedding 档（知识库 / memory 向量化）：不计入用户 token 精力条 ──
//
// 默认走本地 embedding 容器（bge-small-zh-v1.5，512 维）：无 key、无额度、离线可跑。
// 只有显式设置 EMBEDDING_PROVIDER=aliyun 时才切回阿里云百炼（text-embedding-v4 → v2）。
//
// 为什么按 provider 二选一、而不是像聊天那样排一条降级链：
//   不同模型的向量维度不同（本地 512，百炼 v4/v2 1024），一旦在同一个库里混入两种维度，
//   余弦相似度对维度不等的一律返回 0，检索会「静默全失配」——不报错但什么都搜不到。
//   所以 embedding 必须单一来源；换 provider 就要清空 documentchunk 重新入库。
// 注意：DeepSeek 没有 embedding 接口（POST /v1/embeddings 返回 404 not_found），
// 即使对话走 DeepSeek，向量化仍由下面这条链负责。
const LOCAL_EMBEDDING_CHAIN: ModelEntry[] = [
  {
    modelName: "bge-small-zh-v1.5",
    displayName: "本地 bge-small-zh-v1.5",
    provider: "local",
    modelType: "embedding",
    tier: "low",
  },
];

const ALIYUN_EMBEDDING_CHAIN: ModelEntry[] = [
  { modelName: "text-embedding-v4", displayName: "通义向量 v4", provider: "aliyun", modelType: "embedding", tier: "low", freeQuotaEnd: "2026-11-07" },
  { modelName: "text-embedding-v2", displayName: "通义向量 v2", provider: "aliyun", modelType: "embedding", tier: "low", freeQuotaEnd: "2026-11-07" },
];

/** 已耗尽模型（进程内记忆：403 后加入，本进程不再重试） */
const exhaustedModels = new Set<string>();

/** 临时限流模型（429/rate limit）：冷却到期前跳过，到期后自动恢复 */
const rateLimitedUntil = new Map<string, number>();

export function markModelExhausted(modelName: string): void {
  exhaustedModels.add(modelName);
}

/** 标记限流冷却（默认 60s，避免免费档限流把模型永久禁掉） */
export function markModelRateLimited(modelName: string, cooldownMs = 60_000): void {
  rateLimitedUntil.set(modelName, Date.now() + cooldownMs);
}

/** 模型是否当前可用（未永久耗尽、且不在限流冷却中） */
function isModelAvailable(name: string): boolean {
  if (exhaustedModels.has(name)) return false;
  const until = rateLimitedUntil.get(name);
  if (until === undefined) return true;
  if (Date.now() >= until) {
    rateLimitedUntil.delete(name); // 冷却结束，恢复
    return true;
  }
  return false;
}

/** 是否临时限流错误（429 / rate limit）—— 冷却后恢复，不永久禁用 */
function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("429") || /rate.?limit/i.test(msg);
}

/** 是否余额/免费额度不足类错误（阿里百炼 AllocationQuota.FreeTierOnly、各家的 quota/balance/rate limit/429） */
export function isQuotaError(err: unknown): boolean {
  const match = (msg: string) =>
    msg.includes("AllocationQuota.FreeTierOnly") ||
    msg.includes("InsufficientBalance") ||
    msg.includes("insufficient_quota") ||
    msg.includes("InsufficientQuota") ||
    /\bquota\b/i.test(msg) ||
    /\bbalance\b/i.test(msg) ||
    /rate.?limit/i.test(msg) ||
    msg.includes("429");

  const msg = err instanceof Error ? err.message : String(err);
  if (match(msg)) return true;

  // AI SDK 会把原始错误包成 AI_RetryError（内部重试 N 次后才抛）：
  // 顶层 message 可能不含关键字，需深入 lastError / errors 检查
  const wrapped = err as { lastError?: unknown; errors?: unknown[] };
  if (wrapped.lastError !== undefined) {
    const nested = wrapped.lastError instanceof Error ? wrapped.lastError.message : String(wrapped.lastError);
    if (match(nested)) return true;
  }
  if (Array.isArray(wrapped.errors)) {
    for (const sub of wrapped.errors) {
      const nested = sub instanceof Error ? sub.message : String(sub);
      if (match(nested)) return true;
    }
  }
  return false;
}

/** 取某档可用候选链（过滤已耗尽 / 未配置 key 的 provider） */
export function getChain(tier: ModelTier): ModelEntry[] {
  const chain = tier === "high" ? HIGH_CHAIN : LOW_CHAIN;
  return chain.filter((e) => {
    if (e.exhausted) return false; // 人工标记「已用完」：直接跳过，不再试 403
    if (!isModelAvailable(e.modelName)) return false;
    if (!isKeyConfigured(PROVIDER_CONFIG[e.provider].apiKey)) return false;
    return true;
  });
}

/** 取某档第一个可用模型 */
export function pickModel(tier: ModelTier): ModelEntry {
  const chain = getChain(tier);
  if (chain.length === 0) {
    throw new Error(`[model-pool] ${tier} 档所有模型均不可用（额度耗尽或未配置 key）`);
  }
  return chain[0];
}

/** 取 embedding 档可用候选链（按 EMBEDDING_PROVIDER 选单一来源，过滤已耗尽 / 未配置 key） */
function getEmbeddingChain(): ModelEntry[] {
  const preferred = (process.env.EMBEDDING_PROVIDER || "local").toLowerCase();
  const chain = preferred === "aliyun" ? ALIYUN_EMBEDDING_CHAIN : LOCAL_EMBEDDING_CHAIN;
  return chain.filter((e) => {
    if (e.exhausted) return false; // 人工标记「已用完」：直接跳过
    if (!isModelAvailable(e.modelName)) return false;
    if (NO_KEY_PROVIDERS.has(e.provider)) return true;
    if (!isKeyConfigured(PROVIDER_CONFIG[e.provider].apiKey)) return false;
    return true;
  });
}

/** 按模型建原始 OpenAI SDK 客户端 */
export function createClientFor(entry: ModelEntry): OpenAI {
  const { baseURL, apiKey } = PROVIDER_CONFIG[entry.provider];
  if (!NO_KEY_PROVIDERS.has(entry.provider) && !isKeyConfigured(apiKey)) {
    throw new Error(`[model-pool] ${entry.provider} 未配置有效 API key`);
  }
  // maxRetries=0：429/403 直接抛给模型池切下一个模型，SDK 不重试已耗尽/限流的模型
  return new OpenAI({ apiKey, baseURL, maxRetries: 0 });
}

/** 按模型建 AI SDK 模型（model 原样传 entry.modelName，禁止简写） */
export function createModelFor(entry: ModelEntry): LanguageModel {
  const { baseURL, apiKey } = PROVIDER_CONFIG[entry.provider];
  if (!NO_KEY_PROVIDERS.has(entry.provider) && !isKeyConfigured(apiKey)) {
    throw new Error(`[model-pool] ${entry.provider} 未配置有效 API key`);
  }
  return createOpenAI({ apiKey, baseURL }).chat(entry.modelName);
}

export interface PooledResult<T> {
  data: T;
  model: string;
}

/**
 * 向量化（知识库 / memory embedding）：
 * 单一 provider 内按序尝试，额度耗尽才降级到同 provider 的下一个模型。
 * 本地服务有冷启动窗口（容器重启要重新载模型），对 503 / 连接失败做一次短重试。
 * 注意：不计入用户 token 精力条 —— 不 recordUsage、不 enforce 每日限额。
 */
export async function embeddingWithFallback(
  input: string | string[]
): Promise<PooledResult<number[][]>> {
  const chain = getEmbeddingChain();
  if (chain.length === 0) {
    const preferred = (process.env.EMBEDDING_PROVIDER || "local").toLowerCase();
    throw new Error(
      preferred === "aliyun"
        ? "[model-pool] embedding 不可用：EMBEDDING_PROVIDER=aliyun 但未配置有效 EMBEDDING_API_KEY / ALIYUN_API_KEY"
        : "[model-pool] embedding 不可用：本地向量服务未启用"
    );
  }
  let lastErr: unknown;
  for (const entry of chain) {
    // 本地容器冷启动（重新加载 ONNX 模型）约 2-4s，给一次重试机会
    const maxAttempts = entry.provider === "local" ? 2 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const client = createClientFor(entry);
        const res = await client.embeddings.create({
          model: entry.modelName,
          input,
          // 显式要 float：SDK 默认改请求 encoding_format=base64 再本地解码，
          // 任何不严格实现 base64 的服务端都会让向量静默错位（曾出现过全 0 向量）
          encoding_format: "float",
        });
        const sorted = [...res.data].sort((a, b) => a.index - b.index);
        console.log(`[model-pool] embedding 使用 model=${entry.modelName} provider=${entry.provider}`);
        return { data: sorted.map((item) => item.embedding), model: entry.modelName };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);

        // 本地服务未就绪 / 短暂拒连：重试一次，仍失败再抛，避免上传阶段误报成"额度问题"
        if (
          entry.provider === "local" &&
          attempt < maxAttempts &&
          /503|ECONNREFUSED|ECONNRESET|fetch failed|socket hang up/i.test(msg)
        ) {
          console.warn(`[model-pool] 本地向量服务暂不可用，1.5s 后重试：${msg}`);
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }

        if (entry.provider === "local") {
          throw new Error(
            `[model-pool] 本地向量服务不可用（${PROVIDER_CONFIG.local.baseURL}）：${msg}。` +
              `请确认容器已启动：docker compose ps embedding && docker compose logs --tail=50 embedding`
          );
        }

        if (isQuotaError(err)) {
          if (isRateLimitError(err)) {
            markModelRateLimited(entry.modelName);
            console.warn(`[model-pool] ${entry.modelName} 触发限流，冷却 60s 后重试`);
          } else {
            markModelExhausted(entry.modelName);
            console.warn(`[model-pool] ${entry.modelName} 免费额度耗尽，降级`);
          }
          lastErr = err;
          break; // 换下一个模型
        }
        throw err;
      }
    }
  }
  throw lastErr ?? new Error(`[model-pool] embedding 档所有模型请求失败`);
}

/** 用量上下文：传了就记账；enforce=true（交互式面）超限时抛 UsageLimitError */
export interface UsageContext {
  userId: string;
  surface: string;
  enforce?: boolean;
}

/** 原始 completions：按档逐个尝试，额度耗尽自动降级到下一个模型 */
export async function completionsWithFallback<T>(
  tier: ModelTier,
  fn: (entry: ModelEntry, client: OpenAI, extraBody: Record<string, unknown>) => Promise<T>,
  usage?: UsageContext
): Promise<PooledResult<T>> {
  const chain = getChain(tier);
  if (chain.length === 0) throw new Error(`[model-pool] ${tier} 档无可用的模型`);
  if (usage?.enforce) await assertInteractiveUsageAllowed(usage.userId);
  let lastErr: unknown;
  for (const entry of chain) {
    try {
      const client = createClientFor(entry);
      // 思考类模型需开启 enable_thinking，否则只输出 reasoning_content、content 为空
      const extraBody = entry.thinking ? { extra_body: { enable_thinking: true } } : {};
      const data = await fn(entry, client, extraBody);
      if (usage) {
        const u = (data as { usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } })?.usage;
        await recordUsage({
          userId: usage.userId,
          surface: usage.surface,
          tier,
          model: entry.modelName,
          inputTokens: u?.prompt_tokens ?? 0,
          outputTokens: u?.completion_tokens ?? 0,
          totalTokens: u?.total_tokens ?? 0,
        });
      }
      console.log(`[model-pool] completions 使用 model=${entry.modelName} tier=${tier}`);
      return { data, model: entry.modelName };
    } catch (err) {
      if (isQuotaError(err)) {
        if (isRateLimitError(err)) {
          markModelRateLimited(entry.modelName);
          console.warn(`[model-pool] ${entry.modelName} 触发限流，冷却 60s 后重试`);
        } else {
          markModelExhausted(entry.modelName);
          console.warn(`[model-pool] ${entry.modelName} 免费额度耗尽，降级`);
        }
        lastErr = err;
        continue;
      }
      throw err;
    }
  }
  throw lastErr ?? new Error(`[model-pool] ${tier} 档所有模型请求失败`);
}

export interface PooledStream {
  stream: ReadableStream<string>;
  model: string;
}

type StreamTextOptions = Parameters<typeof streamText>[0];

/** 流式（streamText）：剥取首个 chunk 以在返回给客户端前暴露 403，额度耗尽自动换下一个模型 */
export async function streamTextWithFallback(
  tier: ModelTier,
  build: (entry: ModelEntry, model: LanguageModel) => StreamTextOptions,
  usage?: UsageContext
): Promise<PooledStream> {
  const chain = getChain(tier);
  if (chain.length === 0) throw new Error(`[model-pool] ${tier} 档无可用的模型`);
  if (usage?.enforce) await assertInteractiveUsageAllowed(usage.userId);
  let lastErr: unknown;
  for (const entry of chain) {
    try {
      const model = createModelFor(entry);
      // maxRetries=0：429/403 直接抛给模型池切下一个模型，SDK 不重试已耗尽/限流的模型
      const options = { ...build(entry, model), maxRetries: 0 };
      // 思考类模型注入 enable_thinking（extra_body），否则只出 reasoning 不出内容
      if (entry.thinking) {
        options.providerOptions = {
          ...(options.providerOptions ?? {}),
          openai: {
            ...((options.providerOptions?.openai ?? {}) as Record<string, unknown>),
            extraBody: { enable_thinking: true },
          },
        } as StreamTextOptions["providerOptions"];
      }
      // 记账：包一层 onEnd（先跑调用方原 onEnd，再记录本次用量）。只在成功的模型上包。
      if (usage) {
        const originalOnEnd = options.onEnd;
        const rec = {
          userId: usage.userId,
          surface: usage.surface,
          tier,
          model: entry.modelName,
        };
        options.onEnd = async (event) => {
          await originalOnEnd?.(event);
          await recordUsage({
            ...rec,
            inputTokens: event.usage?.inputTokens ?? 0,
            outputTokens: event.usage?.outputTokens ?? 0,
            totalTokens: event.usage?.totalTokens ?? 0,
          });
        };
      }
      const result = streamText(options);
      const textStream = toTextStream({ stream: result.stream });
      const { stream } = await peelFirstChunk(textStream);
      console.log(`[model-pool] stream 使用 model=${entry.modelName} tier=${tier}`);
      return { stream, model: entry.modelName };
    } catch (err) {
      if (isQuotaError(err)) {
        if (isRateLimitError(err)) {
          markModelRateLimited(entry.modelName);
          console.warn(`[model-pool] ${entry.modelName} 触发限流，冷却 60s 后重试`);
        } else {
          markModelExhausted(entry.modelName);
          console.warn(`[model-pool] ${entry.modelName} 免费额度耗尽，降级`);
        }
        lastErr = err;
        continue;
      }
      throw err;
    }
  }
  throw lastErr ?? new Error(`[model-pool] ${tier} 档所有模型请求失败`);
}

/** 读取流的第一个 chunk（模型 403 会在此时抛出，从而触发降级）；成功则返回「首块 + 剩余」的合成流 */
async function peelFirstChunk(
  stream: ReadableStream<string>
): Promise<{ stream: ReadableStream<string> }> {
  const reader = stream.getReader();
  const first = await reader.read();
  if (first.done) {
    reader.releaseLock();
    return { stream: new ReadableStream<string>({ start(c) { c.close(); } }) };
  }
  const out = new ReadableStream<string>({
    async start(controller) {
      controller.enqueue(first.value);
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(value);
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      } finally {
        reader.releaseLock();
      }
    },
    cancel(reason) {
      void reader.cancel(reason);
    },
  });
  return { stream: out };
}
