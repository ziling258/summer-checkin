// ============================================================
// 工具执行统一错误处理
//
// 关键点：失败时必须 throw，而不是 return { success: false }。
// 原因：AI SDK 会把 throw 出去的 Error 标记成 isError 的 tool-result 回灌给模型，
// 模型看到"这一步失败了"才会自我纠正（换个参数重试 / 如实告诉用户）。
// 如果 catch 后返回一个普通对象，模型会把它当成正常结果继续往下推理，
// 甚至向用户汇报"已经帮你删好了" —— 而实际什么都没发生。
// ============================================================

/** 工具执行失败。抛出后会被 AI SDK 转成 isError tool-result。 */
export class ToolExecutionError extends Error {
  constructor(
    readonly toolName: string,
    message: string
  ) {
    super(message);
    this.name = "ToolExecutionError";
  }
}

/**
 * 执行工具逻辑，失败时抛出 ToolExecutionError。
 * 成功时原样返回 fn() 的结果（不修改结构），
 * 确保 LLM 收到的 tool-result 结构不变。
 */
export async function safeExecute<T>(
  label: string,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "数据库操作失败，请稍后重试";
    console.error(`[${label}] 执行失败:`, error);
    throw new ToolExecutionError(label, message);
  }
}
