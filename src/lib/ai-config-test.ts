import OpenAI from "openai";
import { describeApiError } from "@/lib/model-pool";

// ============================================================
// 端点连通性自检
//
// 用户填完 Key 之后最想知道的是「这玩意儿到底能不能用」。
// 这里发一次最小的 chat.completions 请求（max_tokens: 1），
// 把成功/失败翻译成人话返回，而不是让他自己去猜 502 是什么意思。
//
// 单独成文件而不是塞进 actions：这是纯出站 HTTP，不涉及数据库，
// 将来如果要在别处（比如健康检查脚本）复用也能直接导入。
// ============================================================

export interface EndpointProbeResult {
  ok: boolean;
  /** 失败原因（已翻译成人话）；成功时为空 */
  error?: string;
  /** 往返耗时，用来给用户一个「慢不慢」的直观感受 */
  latencyMs?: number;
}

/** 探测超时：不设的话，端点不通时用户会盯着转圈直到浏览器超时 */
const PROBE_TIMEOUT_MS = 15_000;

export async function probeChatEndpoint(params: {
  baseURL: string;
  apiKey: string;
  model: string;
}): Promise<EndpointProbeResult> {
  const startedAt = Date.now();
  const client = new OpenAI({
    apiKey: params.apiKey,
    baseURL: params.baseURL,
    maxRetries: 0,
    timeout: PROBE_TIMEOUT_MS,
  });

  try {
    await client.chat.completions.create({
      model: params.model,
      messages: [{ role: "user", content: "ping" }],
      max_tokens: 1,
      stream: false,
    });
    return { ok: true, latencyMs: Date.now() - startedAt };
  } catch (err) {
    return { ok: false, error: describeApiError(err) };
  }
}
