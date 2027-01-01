"use client";

import { useActionState, useState, useTransition } from "react";
import { saveApiConfig, testApiConfig, clearApiConfig } from "@/components/settings/api-actions";
import type { ApiConfigSummary } from "@/lib/ai-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

// ============================================================
// 用户自带 API 配置表单（BYOK）
//
// 设计上是「一屏写完全部」：地址 + 模型 + Key 三个输入框，
// 不做供应商预设下拉 —— 任何兼容 OpenAI 协议的服务都能用同一套输入。
//
// 三个操作：
//   · 保存       —— 只做格式校验（地址合法、模型非空、Key 长度合理），不测连通性
//   · 测试连接   —— 真正发一次最小请求，失败会告诉你是 Key 错了还是地址错了
//   · 清除       —— 删掉配置，之后聊天会提示去配置
//
// 为什么保存时不测连通性：测一次最长要等 15 秒（PROBE_TIMEOUT_MS）。
// 「点保存要等 15 秒」是很差的体验，而且用户往往还没填完模型名。
// 所以拆成两步：先存下来，想验证再单独点。
// ============================================================

interface Props {
  summary: ApiConfigSummary;
}

export function ApiKeyForm({ summary }: Props) {
  const [testPending, startTest] = useTransition();
  const [clearPending, startClear] = useTransition();
  // 只在本次会话里测过才显示耗时；跨刷新回显意义不大，还会让人以为是持续的监控
  const [latency, setLatency] = useState<number | undefined>(undefined);

  async function handleSave(_prev: unknown, formData: FormData) {
    const result = await saveApiConfig(formData);
    if (!result.success) {
      toast.error(result.error);
      return { success: false };
    }
    toast.success("已保存");
    return { success: true };
  }

  const [, formAction, savePending] = useActionState(handleSave, null);

  function handleTest() {
    startTest(async () => {
      const result = await testApiConfig();
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setLatency(result.data?.latencyMs);
      toast.success(
        result.data?.latencyMs !== undefined
          ? `连上了，往返 ${result.data.latencyMs}ms`
          : "连上了"
      );
    });
  }

  function handleClear() {
    startClear(async () => {
      const result = await clearApiConfig();
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setLatency(undefined);
      toast.success("已清除，之后 AI 功能会要求重新配置");
    });
  }

  return (
    <div className="space-y-5">
      {/* 状态回显 */}
      <div className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 text-xs leading-relaxed">
        {summary.configured ? (
          <div className="space-y-1">
            <p className="text-foreground">
              当前使用：<span className="font-medium">{summary.baseUrl}</span>
            </p>
            <p className="text-muted-foreground">
              模型 {summary.model} · Key {summary.keyHint}
            </p>
            {summary.lastTestedAt ? (
              summary.lastTestOk ? (
                <p className="text-emerald-400">上次验证通过</p>
              ) : (
                <p className="text-destructive">
                  上次验证失败：{summary.lastTestError ?? "未知错误"}
                </p>
              )
            ) : (
              <p className="text-muted-foreground">还没验证过，建议点一下「测试连接」</p>
            )}
          </div>
        ) : (
          <p className="text-muted-foreground">
            还没配置。填好下面的三项就能用 AI 功能了 —— 你的 Key 只存在你自己的账号里，
            加密保存，不会展示给任何人。
          </p>
        )}
      </div>

      <form action={formAction} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="baseUrl">接口地址</Label>
          <Input
            id="baseUrl"
            name="baseUrl"
            placeholder="https://api.deepseek.com/v1"
            defaultValue={summary.baseUrl ?? ""}
            required
          />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            任何兼容 OpenAI 协议的服务都可以。多数地址以 /v1 结尾：
            DeepSeek 用 https://api.deepseek.com/v1，
            阿里云百炼用 https://dashscope.aliyuncs.com/compatible-mode/v1
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="model">模型名</Label>
          <Input
            id="model"
            name="model"
            placeholder="deepseek-chat"
            defaultValue={summary.model ?? ""}
            required
          />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            填完整模型名，可用英文逗号追加最多两个同端点备用模型。测试只检查首个模型，切换后按实际模型计费。
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="apiKey">API Key</Label>
          <Input
            id="apiKey"
            name="apiKey"
            type="password"
            autoComplete="off"
            placeholder={summary.configured ? "留空表示不修改" : "sk-..."}
          />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            只保存在服务端，AES-256-GCM 加密后入库
          </p>
        </div>

        <div className="space-y-2 rounded-lg border border-white/8 bg-white/[0.02] p-3">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs">
            <input
              type="checkbox"
              name="disableThinking"
              defaultChecked={summary.disableThinking ?? false}
              className="mt-0.5 size-3.5 accent-primary"
            />
            <span>
              <span className="text-foreground">发送「关闭思考」参数</span>
              <span className="block text-[11px] leading-relaxed text-muted-foreground">
                只对 DeepSeek V4 系列有意义（能省 token、首字更快）。
                其他服务收到这个参数可能直接报错，不确定就别勾。
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 text-xs">
            <input
              type="checkbox"
              name="sendReasoningEffort"
              defaultChecked={summary.sendReasoningEffort ?? false}
              className="mt-0.5 size-3.5 accent-primary"
            />
            <span>
              <span className="text-foreground">发送「思考深度」参数</span>
              <span className="block text-[11px] leading-relaxed text-muted-foreground">
                主动请求高推理强度，适合 DeepSeek / OpenAI 的推理模型。
                不勾就用服务端的默认值。
              </span>
            </span>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={savePending}>
            {savePending ? "保存中..." : "保存"}
          </Button>
          {summary.configured && (
            <>
              <Button type="button" variant="outline" onClick={handleTest} disabled={testPending}>
                {testPending ? "测试中..." : latency !== undefined ? `测试连接（${latency}ms）` : "测试连接"}
              </Button>
              <Button type="button" variant="ghost" onClick={handleClear} disabled={clearPending}>
                {clearPending ? "清除中..." : "清除配置"}
              </Button>
            </>
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          提示：保存后如果不点测试，下一次聊天会自己验证；失败时聊天窗口会告诉你具体原因。
        </p>
      </form>
    </div>
  );
}
