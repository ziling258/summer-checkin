# 11 · 用户自带 API（BYOK）

> 这一篇讲的是这轮改造中最"产品化"的一件事：把 AI 的费用和额度从部署方身上挪到用户自己身上。
> 听起来只是"换个地方读 Key"，实际上牵动了数据库、加密、错误处理、UI 和部署配置五层。

---

## 一、改造前后到底差在哪

### 改造前

```
用户 A ─┐
用户 B ─┼──► /api/ai ──► model-pool.ts ──► process.env.DEEPSEEK_API_KEY ──► DeepSeek
用户 C ─┘                                      （同一个 Key，同一份额度）
```

部署者在 `.env` 里配一次 Key，所有访问者共用。问题很直接：

1. **钱是部署方出的**。每多一个用户，账单就多一份。
2. **额度是共享的**。一个人把免费额度用光，全站都不可用。
3. **出了问题查不到是谁**。`TokenUsage` 表能记到 `userId`，但账单只有一个。
4. **上线即负债**。你把这个项目开源出去，别人部署就得自己去申请 Key。

### 改造后

```
用户 A ──► /api/ai ──► model-pool.ts ──► getChatConnection(A) ──► A 自己的 Key ──► A 选的端点
用户 B ──► /api/ai ──► model-pool.ts ──► getChatConnection(B) ──► B 自己的 Key ──► B 选的端点
```

部署方的 `.env` 里**没有任何 AI Key**。谁用谁掏钱，谁的额度耗尽了只影响他自己。

---

## 二、为什么是「任意 OpenAI 兼容端点」而不是「选一个供应商」

这是设计时最重要的一次取舍。三个选项：

| 方案 | 优点 | 缺点 |
|---|---|---|
| A. 只支持 DeepSeek | 代码最简单，一个输入框 | 用户必须有 DeepSeek 账号，劝退一大半 |
| B. 下拉选供应商（DeepSeek / 阿里云 / OpenAI…）+ 预置模型列表 | 用户体验最好 | 每加一家要写一份配置，模型名会过期，维护成本高 |
| C. **用户填 baseURL + Key + 模型名** | 一套输入框覆盖所有服务，新增供应商零改动 | 用户要知道自己的地址是什么 |

选了 **C**。理由：

- **兼容性最广**。DeepSeek、阿里云百炼、OpenAI、硅基流动、Together、本地 Ollama、vLLM…… 只要能接 OpenAI 协议，同一套输入框就能用。
- **不会过期**。B 方案里预置的模型列表，供应商一改名字就失效，而 C 方案的模型名是用户自己填的，永远不会和代码里的硬编码对不上。
- **代价可控**。用户在设置页看到「多数地址以 `/v1` 结尾」的提示 + 两个真实例子，多数人照着抄就行。

这个取舍在面试里是个好素材：**「我没有做供应商下拉，因为那会让新增供应商变成一次代码改动。改成一个自由输入框之后，这个项目能接任何 OpenAI 兼容服务，包括用户自己跑的 Ollama。」**

---

## 三、数据怎么存

### 表结构

```sql
CREATE TABLE "userapiconfig" (
    "userId"              TEXT NOT NULL,
    "baseUrl"             TEXT NOT NULL,
    "model"               TEXT NOT NULL,
    "apiKeyCipher"        TEXT NOT NULL,   -- 密文，不是明文
    "keyHint"             TEXT NOT NULL,   -- 只存末四位，界面回显用
    "disableThinking"     BOOLEAN NOT NULL DEFAULT false,
    "sendReasoningEffort" BOOLEAN NOT NULL DEFAULT false,
    "lastTestedAt"        TIMESTAMP(3),
    "lastTestOk"          BOOLEAN,
    "lastTestError"       TEXT,
    "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"           TIMESTAMP(3) NOT NULL,
    CONSTRAINT "userapiconfig_pkey" PRIMARY KEY ("userId")
);
```

### 三个关键决定

**① 为什么独立成表，而不是加在 `user` 表上？**

`user` 是 better-auth 管理的会话主体。`getSession()` 返回的 `session.user` 会一路被带到客户端（Server Component props、API 响应）。如果把密钥字段挂在 `user` 上，迟早有一天会被某个 `select: *` 带出去。

独立成表之后，`session.user` 里**物理上不存在**这些字段，从根上堵死了这条路。这是「用架构消除风险」而不是「靠人记住别写错」。

**② 为什么存密文而不是明文？**

`AES-256-GCM`，格式 `v1:iv:tag:ciphertext`，四段用冒号分隔，全部 base64。

密钥从哪来？`BETTER_AUTH_SECRET` 经 SHA-256 派生：

```ts
const key = createHash("sha256").update(process.env.BETTER_AUTH_SECRET!).digest();
```

**为什么不单独加一个 `API_KEY_ENCRYPTION_SECRET` 环境变量？** 因为每多一个必配变量，就多一条「忘了配 → 报错或降级成明文」的失败路径。复用已经必配的 `BETTER_AUTH_SECRET`，部署方不需要多做任何事。

代价是：**换掉 `BETTER_AUTH_SECRET` 会让所有旧的密文解不开**。这个代价可接受，因为：

- 换 secret 本来就是一件"所有人重新登录"的大事；
- 解不开时代码**不会静默回退到默认 Key**，而是当"没配置"处理，用户重新填一次即可。

这最后一点是安全设计里最关键的一条：**解密失败绝不能让系统退回到某个别人能用的 Key**。

**③ 为什么 `keyHint` 要单独存一列？**

界面上要显示"已配置 `sk-****abcd`"，让用户确认「我填的是哪个」。如果每次都解密再截取，等于每次打开设置页都在内存里多复制一次明文。存一个末四位就够了，`maskKey()` 负责生成：

```ts
sk-1234567890abcdef  →  sk-1234****cdef
```

---

## 四、一次调用的完整路径

以「用户发一条聊天消息」为例：

```
1. POST /api/ai
   ├─ getAuthUser()                    → 没登录：401
   ├─ assertInteractiveUsageAllowed()  → 今日额度用完：流式返回「没精力了」
   ├─ hasChatConfig(user.id)           → 没配置：428 + code:"NO_API_CONFIG"
   │                                      前端 toast：「请到主页 → API 设置」
   └─ 继续...
2. streamTextWithFallback("high", build, { userId, surface: "agent", enforce: true })
   ├─ resolveConnection(usage)
   │   └─ getChatConnection(userId)
   │       ├─ prisma.userApiConfig.findUnique({ where: { userId } })
   │       ├─ decryptSecret(row.apiKeyCipher)  ← 解不开就 return null
   │       └─ return { baseURL, apiKey, model, disableThinking, sendReasoningEffort }
   │   └─ null → throw MissingApiConfigError
   ├─ createModelFor(conn, tier)
   │   └─ createOpenAI({ apiKey, baseURL, fetch: withBodyExtras(...) }).chat(conn.model)
   ├─ streamProviderOptions(conn, tier, caller)
   └─ streamText(options) → peelFirstChunk() → 返回流
3. 结束后 → recordUsage() 记到 TokenUsage 表（带 userId）
```

### 为什么要「先读一个 chunk」

`peelFirstChunk()` 是这条链路上最不直观的一段。

HTTP 服务的错误（401 Key 无效、404 模型名不对、429 限流）都发生在**响应头阶段**，此时流还没开始，能正常抛错。但如果服务端把请求接受了、才开始处理时才发现额度没了，这个错误会出现在**流里面**（作为一个 error 事件）。

如果直接把流交给前端，前端会先渲染一个空气泡，然后卡住或报一个看不懂的错。`peelFirstChunk()` 的做法是：在返回给调用方之前，先 `reader.read()` 一次。如果第一个 chunk 是错误，就地抛出，让上层走降级/报错逻辑；如果正常，把「这个 chunk + 剩下的流」拼成一个新的流返回。

```ts
const first = await reader.read();
if (first.done) return emptyStream;
return { stream: prepend(first.value, remainingStream), model: entry.modelName };
```

这个设计在 BYOK 之后更重要了 —— 以前 Key 是部署方的，错了是部署方的错；现在 Key 是用户自己填的，任何错误都得翻译成他能看懂的话。

---

## 五、错误信息怎么翻译成人话

用户填错 Key 是**最高频**的失败场景，而这恰恰是 AI SDK 错误信息最难看的地方（`APICallError: 401 status code (no body)`）。

`describeApiError()` 干的就是这件事：

| 原始错误的特征 | 返回给用户的话 |
|---|---|
| `401` / `unauthorized` | API Key 无效或已失效，请到「主页 → API 设置」重新填写 |
| `403` / `insufficient` / `balance` / `quota` / `额度` / `欠费` | 你的 API 额度不足或无权访问该模型，请检查账户余额 |
| `404` / `model.*not.*found` / `does not exist` | 该端点找不到这个模型名，请检查「模型」一栏是否与供应商文档一致 |
| `429` / `rate.?limit` | 请求过于频繁，稍等几秒再试 |
| `ENOTFOUND` / `ECONNREFUSED` / `fetch failed` / `socket hang up` | 连不上你填的接口地址，请检查 Base URL 是否完整（通常以 `/v1` 结尾） |
| 其它 | AI 服务出错了，请稍后重试或检查 API 设置 |

注意这里有个产品判断：**没有把原始技术错误直接展示给用户**。`APICallError: 401 status code` 对开发者有用，对用户毫无意义。原始错误照常 `console.error` 打日志，展示给用户的是翻译过的版本。

---

## 六、思考参数：为什么做成两个开关

这是本项目最"脏"的一块，也是最能体现"踩过坑"的一块。

### 问题

DeepSeek V4 系列默认开思考。关掉它能省 60% 的 completion token、首字快一倍（实测 `completion_tokens` 80 → 30，首正文 1.08s → 0.55s）。

但 `@ai-sdk/openai` 的 provider options 是 **zod 白名单**，不在 schema 里的键会被静默丢弃：

| 你想发的 | schema 里有吗 | 结果 |
|---|---|---|
| `reasoningEffort: "max"` | ✅ 有（`index.js:727`） | 映射成 `reasoning_effort`，**生效** |
| `extraBody: {...}` | ❌ 没有 | **静默丢弃**（第一版就是这么写的，写了个死代码） |
| `thinking: {type:"disabled"}` | ❌ 没有 | **静默丢弃** |
| `enable_thinking: true` | ❌ 没有 | **静默丢弃** |

而 `OpenAIProviderSettings`（建 provider 时的配置）里也**没有** `transformRequestBody` 这种钩子。

### 解法：两条路

**① effort 走官方字段**

```ts
providerOptions: { openai: { reasoningEffort: "max" } }
```

这条是干净的，SDK 自己会映射。

**② 其余字段走 fetch 钩子**

`@ai-sdk/openai` 允许传自定义 `fetch`。于是在出站前拦截一次，把额外的字段合并进请求体：

```ts
function withBodyExtras(extras: Record<string, unknown>): typeof globalThis.fetch {
  return async (input, init) => {
    if (init && typeof init.body === "string") {
      try {
        init = { ...init, body: JSON.stringify({ ...JSON.parse(init.body), ...extras }) };
      } catch {
        /* 不是 JSON 就原样发出去 */
      }
    }
    return fetch(input, init);
  };
}
```

### 为什么做成"两个开关"而不是自动判断

因为**不是每家服务都认这些字段**：

- OpenAI 的 `gpt-4o` 收到 `thinking` 会直接 400；
- 阿里云百炼认 `enable_thinking`，不认 `thinking`；
- 只有 DeepSeek V4 认 `thinking: {type:"disabled"}`。

代码没法知道用户填的是哪家（他只填了个 URL）。所以最稳妥的做法是：**默认都不发，让用户自己在设置页勾**。

```
☐ 发送「关闭思考」参数   ← 只对 DeepSeek V4 有意义
☐ 发送「思考深度」参数   ← 适合 DeepSeek / OpenAI 的推理模型
```

界面文案里明确写了"不确定就别勾"。这比"自动猜测"诚实得多。

**一个细节**：`disableThinking` 只对 LOW 档生效（聊天室/标题/记忆/拆任务），`sendReasoningEffort` 只对 HIGH 档生效（agent/文档/主对话）。因为这两档的用途本来就不同 —— 轻量面要快，能力面要深。用户勾一个开关，系统按档位自己决定发不发。

**另一个细节**：用户在聊天里点「深度思考」时，那是他**这一句话当下主动要求的**，优先级高于设置页的默认偏好。所以 `streamProviderOptions` 里，调用方显式传的 `reasoningEffort` 永远发；只有没传时才看设置页开关。

---

## 七、完整性与约束

### `UsageContext.userId` 从可选改成必填

改造前：

```ts
export interface UsageContext {
  userId?: string;   // 可选：有些链路（匿名聊天室）没有用户
  surface: string;
  enforce?: boolean;
}
```

改造后：

```ts
export interface UsageContext {
  userId: string;    // 必填
  surface: string;
  enforce?: boolean;
}
```

**为什么？** 因为现在 userId 不只用于记账，还用于**取出 API 配置**。如果它是可选的，任何一处忘了传，编译期不会报错，运行时就会走到"没有 userId → 没有配置 → 用默认 Key"—— 而默认 Key 已经不存在了，于是要么崩要么静默用错。

改成必填之后，**tsc 会把 9 个调用点全部报一遍**。这次改造正是靠这个把 9 处一个不落地找出来的。这是一次「把运行时风险转化成编译期错误」的典型应用。

### 9 个调用点

| 位置 | 档位 | surface | 说明 |
|---|---|---|---|
| `src/app/api/ai/route.ts` | high | agent / studio | 主对话（含 16 个工具） |
| `server/ai.ts` | low | chatroom | 聊天室里 @AI |
| `src/lib/agent/runtime.ts` | high | agent-bg | 后台每日分析 |
| `src/lib/agent/service.ts` | high | agent-bg | 生成计划草案 |
| `src/lib/plan-split.ts` ×2 | low | split | 文档拆任务 / 判断是否需要重拆 |
| `src/lib/deepseek.ts` | low | title | 生成对话标题 |
| `src/lib/memory.ts` | low | memory | 提取长期记忆 |
| `src/app/api/conversations/[id]/title/route.ts` | low | title | 重新生成标题 |

`generateChatTitle(firstMessage, userId)` 的 `userId` 也从可选改成了**必填**，原因同上 —— 以前匿名时回退到部署方 Key，现在没有这个概念了。

### 为什么 embedding 不跟着 BYOK

这是个必须想清楚的问题：既然对话能让用户自带，向量化为什么不也让他自带？

**因为维度会打架。**

- 本地 `bge-small-zh-v1.5`：512 维
- 阿里云 `text-embedding-v4`：1024 维
- OpenAI `text-embedding-3-small`：1536 维

而检索用的余弦相似度长这样：

```ts
function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;   // ← 这一行是灾难现场
  ...
}
```

维度不等直接返回 **0**，不抛错、不告警。结果是：**系统一切正常，但什么都搜不到**。这种静默失败比崩溃难查一百倍。

如果允许用户自带 embedding，还得处理「用户 A 用 512 维、用户 B 用 1024 维」—— 那就得给每个 chunk 加一列 `embeddingModel`，检索时按用户当前的模型过滤，换模型时还得批量重算。这是一个完整的功能（大概 300 行），不是顺手能塞进来的。

所以这轮的取舍是：**对话 BYOK，向量化保持全站统一走本地容器**。

在简历/面试里的说法：
> 「对话模型让用户自带，因为那是个无状态的字符串进、字符串出的接口。向量化我特意没放开，因为向量维度必须全站一致，混用会让余弦相似度静默返回 0——这种 bug 不报错，只是搜不到东西。要放开的话得先给每个 chunk 加模型标识，那是一个独立的功能。」

这个回答能同时展示「知道怎么扩展」和「知道现在不该扩展」。

---

## 八、UI 是怎么做的

### 入口

`个人资料`（实际路由是 `/statistics`）→ 三个按钮：编辑资料 / 修改密码 / **API 设置**。

`API 设置` 按钮上有个小红点，表示还没配置：

```tsx
<Button variant="outline" size="sm" onClick={() => setApiOpen(true)}>
  <Key className="h-4 w-4 mr-1.5" />
  API 设置
  {!apiConfig.configured && <span className="ml-1.5 size-1.5 rounded-full bg-destructive" />}
</Button>
```

这个小红点很重要 —— 没有它，用户不会主动点进去，然后第一次用 AI 时才发现被拦下。

### 表单

三个必填 + 两个可选勾选 + 三个按钮：

```
接口地址  [https://api.deepseek.com/v1          ]
          任何兼容 OpenAI 协议的服务都可以。多数地址以 /v1 结尾：
          DeepSeek 用 ...，阿里云百炼用 ...

模型名    [deepseek-chat                          ]
          必须写完整的模型标识，和供应商文档里一致，不要用简称

API Key   [••••••••••••••••                      ]
          只保存在服务端，AES-256-GCM 加密后入库
          留空表示不修改（已配置时）

☐ 发送「关闭思考」参数   只对 DeepSeek V4 系列有意义
☐ 发送「思考深度」参数   主动请求高推理强度

[保存]  [测试连接]  [清除配置]
```

### 三个操作的差异

- **保存**：只校验格式（URL 合法、模型名非空、Key 长度 ≥ 8）+ 加密落库。**不测连通性** —— 因为测一次要等 15 秒，用户点保存时不想等。
- **测试连接**：解密 → 发一次 `max_tokens: 1` 的最小请求 → 结果写回 `lastTestedAt`/`lastTestOk`/`lastTestError` → toast 显示「连上了，往返 342ms」。
- **清除配置**：`deleteMany`，之后 AI 功能会提示重新配置。

「只改地址/模型、不动 Key」的处理：Key 输入框留空时，沿用库里已有的密文。这让「我觉得模型名写错了想改一下」不用重新粘贴一遍 Key。

---

## 九、部署方需要做什么

**什么都不用做。**

`docker-compose.yml` 里关于 AI 的部分：

```yaml
# 对话模型与 Key 不再从环境变量读：每个用户在「主页 → API 设置」里填自己的端点，
# 加密存进 userapiconfig 表。下面只剩向量化用的本地服务配置（那是全站共用的基础设施）。
EMBEDDING_MODEL: ${EMBEDDING_MODEL:-bge-small-zh-v1.5}
LOCAL_EMBEDDING_BASE_URL: ${LOCAL_EMBEDDING_BASE_URL:-http://embedding:8765/v1}
```

原来的 `DEEPSEEK_API_KEY` / `AGNES_API_KEY` / `ALIYUN_API_KEY` / `DASHSCOPE_API_KEY` / `EMBEDDING_API_KEY` / `EMBEDDING_PROVIDER` 全部删除。

这带来一个副作用值得说：**这个项目现在可以"零成本开源"**。别人 clone 下来，`docker compose up -d`，注册账号，填自己的 Key，就能跑。部署者一分钱不花。

---

## 十、如果让你继续做，下一步是什么

按优先级：

1. **额度预警**（半小时）。`lastTestOk` 之外再加一个"余额不足"状态。现在用户是等到聊天时报错才知道钱花完了。

2. **多配置**（半天）。现在一人只能配一个端点。改成可以存多条（"工作用 DeepSeek，试验用本地 Ollama"），对话时选一个。表结构把 `userId` 主键改成 `id` + `@@unique([userId, name])` 即可。

3. **管理员视角**（一天）。现在管理员完全看不到用户填了什么（这是对的设计）。但如果要做「哪些用户配错了」的运营支持，需要一个只看 `lastTestOk`、不看 Key 的只读接口。

4. **Embedding 也 BYOK**（三天）。见第七节的分析 —— 需要先给 `documentchunk` 加 `embeddingModel` 列，检索时按模型过滤，换模型时后台批量重算。

5. **把 `fetch` 钩子换成正式的中间件**（较远期）。现在 `withBodyExtras` 是"在出站时偷偷改 body"，能用但不够干净。如果哪天 AI SDK 支持了自定义 body 变换，应该换掉。这个代码的价值在于它诚实地记录了一个 SDK 的能力边界。

---

## 十一、面试可以怎么讲

如果被问到「你这个项目的 AI 费用怎么控制的」，标准回答是三层：

> **第一层，钱是谁的。** 我把 Key 做成了用户自带，部署方不承担任何 AI 费用。用户填自己的 OpenAI 兼容端点，Key 用 AES-256-GCM 加密存库，密钥从 `BETTER_AUTH_SECRET` 派生，不额外引入配置项。
>
> **第二层，怎么保证不出错。** 我把 `UsageContext.userId` 从可选改成了必填，让编译器帮我把 9 个调用点全部找出来。这样任何一个新加的链路忘了传 userId，`tsc` 直接报错，不会出现"悄悄用回默认 Key"的情况。
>
> **第三层，出错了怎么办。** AI SDK 的原始错误是 `APICallError: 401 status code`，用户看不懂。我写了一层 `describeApiError`，把 401/403/404/429/网络错误翻译成"去重新填 Key / 检查余额 / 检查模型名 / 稍等再试 / 检查地址是否以 v1 结尾"。另外因为流式请求的错误可能出现在流里面，我做了「先读一个 chunk 再交给前端」的探测，让错误在返回响应之前就暴露出来。

如果被追问「为什么不支持用户自带 embedding」，答第七节最后那段。

如果被追问「这算不算过度设计」，可以承认：

> 「一个人用的项目确实不需要。我做这个是因为要开源给别人部署——如果 Key 在 `.env` 里，每个部署者都得去申请，这个项目就永远只能自己跑。BYOK 让它的部署成本变成零。」
