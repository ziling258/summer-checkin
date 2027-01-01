import OpenAI from "openai";
import { createOpenAI } from "@ai-sdk/openai";
import { streamText, toTextStream, type LanguageModel } from "ai";
import { assertInteractiveUsageAllowed, recordUsage } from "@/lib/usage";
import { getChatConnection, type ChatConnection } from "@/lib/ai-config";

// ============================================================
// 模型池（Model Pool）—— 用户自带端点（BYOK）之后
//
// 改造前：这里维护 HIGH_CHAIN / LOW_CHAIN 两条几十个模型的候选链，按
// process.env 里各家 key 是否配置来过滤，某个 provider 额度耗尽就自动
// 降级到链上下一个。所有访问者共用部署方的一份额度。
//
// 改造后：每个用户在设置页填自己的 OpenAI 兼容端点，模型池只负责
//   1. 取该用户的配置（解密）
//   2. 按档位决定要不要发送思考相关字段
//   3. 调完记账（token 用量仍记到该用户名下，用于"雨宝精力"展示）
//
// 仅尝试当前用户在同一端点填写的模型，不跨用户或服务商切换。
// 思考字段的处理分三条路，都保留着（细节见各函数注释）：
//   - 非流式（原始 OpenAI SDK）：平铺进 body
//   - 流式 + reasoning_effort：走 SDK 原生 providerOptions
//   - 流式 + thinking 开关：借 fetch 钩子补进 body
// 两个开关默认都关，因为非 DeepSeek 的服务收到未知字段会直接 400。
// ============================================================

export type ModelTier = "low" | "high";

/** 传给模型回调的模型信息（原先是 ModelEntry，去掉 provider 概念后只留必要字段） */
export interface ModelEntry {
  /** 完整模型名，调用时原样传递 */
  modelName: string;
  tier: ModelTier;
}

// ============================================================
// 错误类型
// ============================================================

/**
 * 用户还没配置端点。
 *
 * 单独一个类型是为了让上层能区分「用户没填 Key」和「Key 填错了」：
 * 前者应该引导去设置页，后者应该显示服务端返回的具体原因。
 */
export class MissingApiConfigError extends Error {
  constructor() {
    super("还没有配置自己的 API，请到「主页 → API 设置」里填入你的 Key");
    this.name = "MissingApiConfigError";
  }
}

/** 用户配了，但端点拒绝了（401 / 403 / 404 / 欠费 / 模型不存在） */
export class ApiConfigInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiConfigInvalidError";
  }
}

// ============================================================
// 用量上下文
// ============================================================

/**
 * 用量上下文。
 *
 * `userId` 现在是**必填**的：它既用于记账，也用于取出该用户的 API 配置。
 * 这个改动把「谁在调用模型」变成编译期就必须回答的问题 —— 任何一处忘了传，
 * tsc 直接报错，不会出现某条链路悄悄用回默认 Key 的情况。
 */
export interface UsageContext {
  userId: string;
  surface: string;
  enforce?: boolean;
}

export interface PooledResult<T> {
  data: T;
  model: string;
}

export interface PooledStream {
  stream: ReadableStream<string>;
  model: string;
}

// ============================================================
// 思考字段
// ============================================================

/**
 * 非流式请求里要平铺进 body 的思考字段。
 *
 * 实测结论（deepseek-flash，2026-11）：
 * - 默认开启思考，响应里带 reasoning_content；
 * - `thinking:{type:"disabled"}` 才能真正关掉（completion_tokens 80 → 30，首正文 1.08s → 0.55s）；
 * - `reasoning_effort` 只能调深度（low/high/max），关不掉思考；
 * - `enable_thinking` 是阿里云系的开关键，对 DeepSeek 无效（传了也照想）。
 *
 * 这些字段都由用户在自己的设置页显式开启，因为不是每家服务都认：
 * OpenAI 的 gpt-4o 收到 thinking 会 400，DeepSeek 收不到就默认开思考。
 */
function thinkingParams(conn: ChatConnection, tier: ModelTier): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  // 轻量面：用户勾了「关思考」才发，避免非 DeepSeek 端点 400
  if (tier === "low" && conn.disableThinking) body.thinking = { type: "disabled" };
  // 能力面：用户勾了「发思考深度」才发
  if (tier === "high" && conn.sendReasoningEffort) body.reasoning_effort = "high";
  return body;
}

/**
 * 组装 AI SDK 的 `providerOptions`（**仅流式路径**）。
 *
 * `@ai-sdk/openai` 只认 `reasoningEffort`（schema 里是 "none|minimal|low|medium|high|xhigh|max"，
 * 会映射成请求体的 `reasoning_effort`）。其余思考字段走 {@link streamExtraBody}，
 * 所以这里只透 effort。
 *
 * 两级优先：
 * 1. 调用方显式要的（用户在界面上点了「深度思考」→ max）**永远发**，
 *    因为那是他这一句话当下主动要求的，跟他设置页里的默认偏好无关；
 * 2. 设置页开了「发思考深度」才按档位补默认值（HIGH → high）。
 *
 * 其余情况一律不发 —— 给 gpt-4o 之类发 reasoning_effort 会直接 400，
 * 而用户根本不知道是这个字段导致的。
 */
function streamProviderOptions(
  conn: ChatConnection,
  tier: ModelTier,
  caller: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const openai: Record<string, unknown> = { ...caller };
  delete openai.extraBody; // 旧调用方可能还在传，剔除掉免得看着像生效了

  const explicit = caller?.reasoningEffort as string | undefined;
  if (explicit) {
    openai.reasoningEffort = explicit;
    return { openai };
  }
  delete openai.reasoningEffort;

  if (!conn.sendReasoningEffort) {
    return Object.keys(openai).length > 0 ? { openai } : undefined;
  }
  if (tier === "high") openai.reasoningEffort = "high";
  return Object.keys(openai).length > 0 ? { openai } : undefined;
}

/**
 * 流式请求体里 AI SDK schema 装不下的字段（`thinking`）。
 *
 * 「关掉思考」在 `@ai-sdk/openai` 上没有对应字段，providerOptions 又有 zod 白名单，
 * 只能借 provider 的 `fetch` 钩子在请求出站前补进 body（见 {@link createModelFor}）。
 * effort 不在这里处理 —— 它有原生字段，见 {@link streamProviderOptions}。
 */
function streamExtraBody(conn: ChatConnection, tier: ModelTier): Record<string, unknown> | undefined {
  if (tier === "low" && conn.disableThinking) return { thinking: { type: "disabled" } };
  return undefined;
}

/**
 * 包一个在出站前往 JSON body 里补字段的 fetch。
 *
 * AI SDK 的 `providerOptions` 是白名单，`thinking` 不在里面，传了会被静默丢弃
 * （已实测：请求体里根本不出现）；provider 设置里也没有 `transformRequestBody`
 * 之类的钩子，`fetch` 是唯一能不碰 schema 的入口。
 */
function withBodyExtras(extras: Record<string, unknown>): typeof globalThis.fetch {
  return async (input, init) => {
    if (init && typeof init.body === "string") {
      try {
        init = { ...init, body: JSON.stringify({ ...JSON.parse(init.body), ...extras }) };
      } catch {
        // body 不是 JSON（理论上不会）就原样发出去，别为了补字段把请求搞坏
      }
    }
    return fetch(input, init);
  };
}

// ============================================================
// 连接
// ============================================================

/** 用给定连接信息建原始 OpenAI SDK 客户端 */
function buildOpenAIClient(conn: Pick<ChatConnection, "baseURL" | "apiKey">): OpenAI {
  // maxRetries=0：错误直接抛给调用方，由 UI 提示用户去检查自己的 Key，
  // SDK 内部重试只会把「401 很快失败」拖成 3 次退避
  return new OpenAI({ apiKey: conn.apiKey, baseURL: conn.baseURL, maxRetries: 0 });
}

/** 按用户配置建原始 OpenAI SDK 客户端 */
export function createClientFor(conn: ChatConnection): OpenAI {
  return buildOpenAIClient(conn);
}

/** 按用户配置建 AI SDK 模型（model 原样传 conn.model，禁止简写） */
export function createModelFor(conn: ChatConnection, tier: ModelTier): LanguageModel {
  const extras = streamExtraBody(conn, tier);
  return createOpenAI({
    apiKey: conn.apiKey,
    baseURL: conn.baseURL,
    // schema 装不下的思考开关走 fetch 钩子补进 body（effort 有原生字段，不需要走这里）
    ...(extras ? { fetch: withBodyExtras(extras) } : {}),
  }).chat(conn.model);
}

/**
 * 取出该用户的端点，没配就抛 {@link MissingApiConfigError}。
 *
 * 所有对话路径都从这里进来，所以「没配 Key」只有一个出口，
 * 上层只要 catch 这一个类型就能给出统一的引导提示。
 */
async function resolveConnection(usage: UsageContext): Promise<ChatConnection> {
  const conn = await getChatConnection(usage.userId);
  if (!conn) throw new MissingApiConfigError();
  return conn;
}

// ============================================================
// 向量化
// ============================================================

/**
 * 向量化（知识库 / memory embedding）。
 *
 * 固定走本地容器（`src/lib/rag/embedding_service`，bge-small-zh-v1.5，512 维，无需 Key）：
 * 对话模型可以由用户换成任何兼容端点，但向量模型不能跟着换 —— 换一个模型维度就变了
 * （512 vs 1024 vs 1536），库里的旧向量与新的查询向量算余弦时长度不等，
 * `cosineSimilarity` 会返回 0，表现为「检索什么都搜不到」但不报任何错。
 * 要用别的向量模型，必须同时清空 documentchunk 重新入库。
 *
 * 注意：不计入用户 token 精力条 —— 不 recordUsage、不 enforce 每日限额。
 */
export async function embeddingWithFallback(
  input: string | string[],
): Promise<PooledResult<number[][]>> {
  const baseURL = (process.env.LOCAL_EMBEDDING_BASE_URL || "http://embedding:8765/v1").replace(
    /\/+$/,
    "",
  );
  const model = process.env.EMBEDDING_MODEL?.trim() || "bge-small-zh-v1.5";
  // 本地服务不校验 key，但 SDK 构造时要求非空
  const client = buildOpenAIClient({ baseURL, apiKey: "local-embedding-no-auth" });

  // 容器冷启动（重新加载 ONNX 模型）约 2-4s，给一次重试机会
  const maxAttempts = 2;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await client.embeddings.create({
        model,
        input,
        // 显式要 float：SDK 默认改请求 encoding_format=base64 再本地解码，
        // 任何不严格实现 base64 的服务端都会让向量静默错位（曾出现过全 0 向量）
        encoding_format: "float",
      });
      const sorted = [...res.data].sort((a, b) => a.index - b.index);
      return { data: sorted.map((item) => item.embedding), model };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErr = err;
      if (
        attempt < maxAttempts &&
        /503|ECONNREFUSED|ECONNRESET|fetch failed|socket hang up/i.test(msg)
      ) {
        console.warn(`[model-pool] 本地向量服务暂不可用，1.5s 后重试：${msg}`);
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      break;
    }
  }
  throw new Error(
    `[model-pool] 向量服务不可用（${baseURL}）：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
  );
}

// ============================================================
// 对话
// ============================================================

/** 把底层错误翻译成用户能看懂的一句话（用于 UI 提示） */
export function describeApiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (err instanceof MissingApiConfigError) return msg;
  if (/401|unauthorized|invalid.*api.?key|authentication/i.test(msg)) {
    return "API Key 无效或已失效，请到「主页 → API 设置」重新填写";
  }
  if (/403|forbidden|insufficient|balance|quota|欠费|额度/i.test(msg)) {
    return "你的 API 额度不足或无权访问该模型，请检查账户余额";
  }
  if (/404|model.*not.*found|does not exist/i.test(msg)) {
    return "该端点找不到这个模型名，请检查「模型」一栏是否与供应商文档一致";
  }
  if (/429|rate.?limit/i.test(msg)) return "请求过于频繁，稍等几秒再试";
  if (/ENOTFOUND|ECONNREFUSED|fetch failed|socket hang up/i.test(msg)) {
    return "连不上你填的接口地址，请检查 Base URL 是否完整（通常以 /v1 结尾）";
  }
  return "AI 服务出错了，请稍后重试或检查 API 设置";
}

/**
 * 是否余额/免费额度不足类错误。
 *
 * 保留这个判断是因为 UI 对「额度不足」有专门的文案（雨宝宕机），
 * 与「Key 填错」的引导路径不同。
 */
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
    const nested =
      wrapped.lastError instanceof Error ? wrapped.lastError.message : String(wrapped.lastError);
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

// 仅在首段输出和工具执行之前尝试同一用户明确设置的备用模型。
export function canTryAlternative(error: unknown) {
  if (!(error instanceof Error) || error.name === "AbortError") return false;
  const status = "statusCode" in error ? error.statusCode : "status" in error ? error.status : undefined;
  if (typeof status === "number") return [404, 408, 429, 500, 502, 503, 504].includes(status);
  return /fetch failed|ECONNRESET|ETIMEDOUT|model.*not found|rate limit|socket hang up/i.test(
    error.message,
  );
}

export async function completionsWithFallback<T>(
  tier: ModelTier,
  fn: (entry: ModelEntry, client: OpenAI, extraBody: Record<string, unknown>) => Promise<T>,
  usage: UsageContext,
): Promise<PooledResult<T>> {
  if (usage.enforce) await assertInteractiveUsageAllowed(usage.userId);
  const primary = await resolveConnection(usage);
  const models = [...new Set([primary.model, ...(primary.alternatives ?? [])])];
  for (const [index, name] of models.entries()) {
    const conn = { ...primary, model: name };
    let executed = false;
    try {
      const entry: ModelEntry = { modelName: conn.model, tier };
      const client = createClientFor(conn);
      // 思考相关字段（关思考 / 思考深度），平铺进请求体；调用方 ...extraBody 展开后直接生效
      const extraBody = thinkingParams(conn, tier);
      const data = await fn(entry, client, extraBody);
      executed = true;
      const u = (
        data as { usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } }
      )?.usage;
      await recordUsage({
        userId: usage.userId,
        surface: usage.surface,
        tier,
        model: conn.model,
        inputTokens: u?.prompt_tokens ?? 0,
        outputTokens: u?.completion_tokens ?? 0,
        totalTokens: u?.total_tokens ?? 0,
      });
      return { data, model: conn.model };
    } catch (err) {
      if (!executed && index + 1 < models.length && canTryAlternative(err)) continue;
      if (isQuotaError(err)) throw new ApiConfigInvalidError(describeApiError(err));
      throw err;
    }
  }
  throw new MissingApiConfigError();
}

type StreamTextOptions = Parameters<typeof streamText>[0];

/**
 * 流式（streamText）：剥取首个 chunk 以在返回给客户端前暴露 401/403，
 * 这样「Key 失效」能变成一条明确的错误提示，而不是前端收到一个空流。
 */
export async function streamTextWithFallback(
  tier: ModelTier,
  build: (entry: ModelEntry, model: LanguageModel) => StreamTextOptions,
  usage: UsageContext,
  progress?: (name: string) => string,
): Promise<PooledStream> {
  if (usage.enforce) await assertInteractiveUsageAllowed(usage.userId);
  const primary = await resolveConnection(usage);
  const models = [...new Set([primary.model, ...(primary.alternatives ?? [])])];
  for (const [index, name] of models.entries()) {
    const conn = { ...primary, model: name };
    let executed = false;
    try {
      const entry: ModelEntry = { modelName: conn.model, tier };

      const model = createModelFor(conn, tier);
      // maxRetries=0：错误直接抛给调用方，不重试
      const options = { ...build(entry, model), maxRetries: 0 };
      // 思考深度走 SDK 原生字段（extraBody 那条路已被实测证伪，见 streamProviderOptions）
      const providerOptions = streamProviderOptions(
        conn,
        tier,
        options.providerOptions?.openai as Record<string, unknown> | undefined,
      );
      if (providerOptions) {
        options.providerOptions = providerOptions as StreamTextOptions["providerOptions"];
      }

      // 记账：包一层 onEnd（先跑调用方原 onEnd，再记录本次用量）
      const originalOnEnd = options.onEnd;
      const rec = { userId: usage.userId, surface: usage.surface, tier, model: conn.model };
      options.onEnd = async (event) => {
        await originalOnEnd?.(event);
        await recordUsage({
          ...rec,
          inputTokens: event.usage?.inputTokens ?? 0,
          outputTokens: event.usage?.outputTokens ?? 0,
          totalTokens: event.usage?.totalTokens ?? 0,
        });
      };

      const originalStart = options.onToolExecutionStart;
      options.onToolExecutionStart = async (event) => {
        executed = true;
        await originalStart?.(event);
      };
      const result = streamText(options);
      const source = result.stream;
      type Part = typeof source extends ReadableStream<infer Item> ? Item : never;
      const textStream = toTextStream({
        stream: source.pipeThrough(
          new TransformStream<Part, Part>({
            transform(part, controller) {
              if (part.type === "error") throw part.error;
              if (progress && part.type === "tool-call")
                controller.enqueue({
                  type: "text-delta",
                  id: part.toolCallId,
                  text: progress(part.toolName),
                });
              controller.enqueue(part);
            },
          }),
        ),
      });
      const { stream } = await peelFirstChunk(textStream);
      return { stream, model: conn.model };
    } catch (err) {
      if (!executed && index + 1 < models.length && canTryAlternative(err)) continue;
      if (isQuotaError(err)) throw new ApiConfigInvalidError(describeApiError(err));
      throw err;
    }
  }
  throw new MissingApiConfigError();
}

/** 读取流的第一个 chunk（模型 401/403 会在此时抛出）；成功则返回「首块 + 剩余」的合成流 */
async function peelFirstChunk(
  stream: ReadableStream<string>,
): Promise<{ stream: ReadableStream<string> }> {
  const reader = stream.getReader();
  const first = await reader.read();
  if (first.done) {
    reader.releaseLock();
    return {
      stream: new ReadableStream<string>({
        start(c) {
          c.close();
        },
      }),
    };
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
