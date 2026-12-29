# 06 · Agent 子系统

**这一篇要先说一个可能让你有点意外的事实：这个项目里有两套「Agent」，它们互不相干。**

搞清楚这个区别，是你能在面试里把「Agent」讲明白的前提。

---

## 第一部分：什么才算 Agent

### 三个层次

**层次 1：Chatbot（聊天机器人）**

```
用户问 → 模型答
```

单轮、无状态、不能行动。ChatGPT 最开始就是这样。

**层次 2：Tool-using Assistant（会用工具的助手）**

```
用户问 → 模型决定调工具 → 执行 → 结果回灌 → 模型答
         ↑___________ 可以循环多轮 ___________↓
```

能查数据库、能发邮件、能改文件。**Claude / GPT-4 的「工具调用」就是这个层次。**

**层次 3：Agent（智能体）**

```
目标 → 观察环境 → 规划 → 行动 → 观察结果 → 重新规划 → ... → 达成目标
```

关键区别：**自己决定下一步做什么**，而不是执行预先写好的流程。

### 「Agent」这个词被滥用了

行业里现在把层次 2 也叫 Agent，把「固定流程 + 一次 LLM 调用」也叫 Agent。

**所以面试时如果你说「我做了个 Agent」，面试官一定会追问：「它自己规划吗？还是走固定流程？」**

**答不上来，前面的印象全没了。**

---

## 第二部分：本项目的两套

### A 套：聊天里的工具循环（真正的层次 2）

**位置**：`src/app/api/ai/route.ts:208`

```ts
const { stream } = await streamTextWithFallback("high", (_entry, model) => ({
  model,
  system: fullSystem,
  messages: truncatedMessages,
  tools: {
    ...createStudyTools(user.id),
    ...createRAGTool(user.id),
    ...createAgentTools(user.id),
    ...createTodoTools(user.id),
    ...studioTools,
  },
  stopWhen: isStepCount(10),      // ← 最多 10 轮工具调用
  onStepEnd: ...,
}));
```

**特征**：
- ✅ 模型**自己决定**调哪个工具、什么时候停
- ✅ 可以多轮：拿到工具结果后再决定下一步
- ✅ 真正的 ReAct 模式（Reasoning + Acting）
- ❌ **不记录任何 Agent 表**（没有 run、step、toolcall 的持久化——本轮补了 toolcall）

**这是真 Agent。** 但它藏在「聊天」里面，用户看起来只是「AI 帮我查了下我的计划」。

### B 套：后台学习教练（其实是 workflow）

**位置**：`src/lib/agent/runtime.ts:631` 的 `runLearningAgent`

**代码顶部的注释画的是：**

```
Observe → Analyze → Plan → Execute
```

看起来像 Agent 的四阶段。但**实际实现**：

```ts
// Step 1: Observe（查数据库，纯代码）
const context = await observe(userId);
await prisma.agentStep.create({ data: { runId, stepNumber: 1, ... } });

// Step 2+3: Analyze + Plan（一次 LLM 调用同时完成两步）
const analysis = await analyze(context, memories, userId);
await prisma.agentStep.create({ data: { runId, stepNumber: 2, ... } });

// Step 4: Execute（硬编码 switch）
for (const action of analysis.actions) {
  switch (action.type) {
    case "ENCOURAGE": await createNotification(...); break;
    case "CREATE_TASK": await prisma.planTask.create(...); break;
    case "ADJUST_PLAN": await createNotification(...); break;
    case "SEND_REMINDER": await createNotification(...); break;
    case "GENERATE_REPORT": await generateDailyReport(...); break;
  }
}
```

**特征**：
- ❌ 流程是**写死的**：永远是 Observe → Analyze → Execute
- ❌ **一次 LLM 调用，零工具调用**
- ❌ 模型只输出一个 JSON（`{status, findings, actions}`），代码解释执行
- ✅ 每一步都持久化到 `agentRun` / `agentStep` / `agentApproval` / `agentDecision`

**这是 workflow（工作流），不是 agent。**

用 Anthropic 的话说：**「Workflows are systems where LLMs and tools are orchestrated through predefined code paths. Agents are systems where LLMs dynamically direct their own processes.」**

**这段英文如果能背下来，面试直接加分。**

### 为什么会有两套

项目的演进历史：
1. 先做了聊天 + 工具（A 套），这是最自然的需求
2. 后来想做「每天早上自动给我学习建议」，于是加了 B 套

B 套选择固定流程是**有道理的**：
- 定时任务需要可预测（你不知道它要跑多久、花多少钱）
- 后台任务失败要能重试（固定流程容易幂等）
- 每次跑都记录，方便审计

**但代价是：它不能算 Agent。**

---

## 第三部分：B 套的设计细节

虽然是 workflow，但它的**工程设计**依然值得讲。

### 为什么分四张表

| 表 | 记什么 | 为什么需要 |
|---|---|---|
| `agentRun` | 一次运行 | 知道「今天跑了吗、成功没」 |
| `agentStep` | 运行的每一步 | 出问题知道卡在哪 |
| `agentApproval` | 待确认的决策 | 人机协同 |
| `agentDecision` | 决策 + 用户反馈 | 效果评估 |

**这是「可观测性」（observability）设计。** AI 系统最大的问题是「它为什么这么干？」——没有记录就答不了。

### 数据流：从数据库到 prompt

```ts
async function observe(userId): Promise<LearningContext> {
  const [checkins, plans, pendingTasks, goalMemories, todayFocus] = await Promise.all([
    prisma.checkin.findMany({ where: { userId } }),
    prisma.plan.findMany({
      where: { userId, status: "active" },
      include: { tasks: { select: { status: true } } },
    }),
    prisma.todo.findMany({ where: { userId, completed: false }, take: 20 }),
    prisma.userMemory.findMany({ where: { userId, type: "goal" } }),
    prisma.studyRecord.findMany({
      where: { userId, date: startOfLocalDay() },
    }),
  ]);
  // ... 算 streak、算 progress、组装 LearningContext
}
```

**五个查询用 `Promise.all` 并发。** 这很重要：串行的话 5 次数据库往返 × 20ms = 100ms；并发的话 ≈ 20ms。

**这是最基础的性能优化，但很多人不知道。** 面试问「你怎么优化查询」，第一句就该说这个。

### streak 算法

```ts
const checkDates = new Set(checkins.map(c => formatLocalDate(c.checkinDate)));
let streak = 0;
for (let i = 0; i < 365; i++) {
  const d = new Date();
  d.setDate(d.getDate() - i);
  if (checkDates.has(formatLocalDate(d))) streak++;
  else if (i > 0) break;      // ← 注意这个 i > 0
}
```

**`i > 0` 是精髓**：今天还没打卡不算断签。

如果今天是 12-04，用户 12-03 打了卡，12-04 还没打：
- `i=0`（今天）：没打卡，但 `i === 0` → 不 break，继续
- `i=1`（昨天）：有，streak = 1
- `i=2`（前天）：有，streak = 2
- ...

**结果：streak = 2，正确。** 如果去掉 `i > 0`，今天没打卡就 break，streak = 0——用户上午打开 App 看到「连续 0 天」，直接卸载。

**这种「业务规则决定了边界条件」的细节，面试讲出来很有说服力。**

### 时区 bug（本轮修的）

```ts
// 原来
const key = d.toISOString().slice(0, 10);   // ← UTC 日期
```

`toISOString()` 永远返回 UTC 时间。容器设了 `TZ=Asia/Shanghai`，本地时间比 UTC 快 8 小时。

**后果**：
- 北京时间 12-04 早上 7:00 打卡
- `toISOString()` → `2026-12-03T23:00:00Z` → 取日期得 `2026-12-03`
- 系统认为你「12-03 打的卡」
- 而「今天」用的是本地时间 → `format(new Date())` → `2026-12-04`
- 差一天 → **连续打卡直接断**

**每天 00:00-08:00 打卡的用户，streak 永远是 1。**

**这是「时区」类 bug 的经典形态**：只在特定时区、特定时间段出现，本地开发（如果开发者在中国、用本地时间）可能看不出来，但容器里一跑就错。

**本轮修复**：新建 `src/lib/date.ts`，提供四个函数：

```ts
formatLocalDate(d)      // 本地时区的 "YYYY-MM-DD"
startOfLocalDay(d)      // 本地时区的当天 00:00
startOfLocalWeek(d)     // 本地时区的本周一
daysAgoLocal(days)      // 本地时区的 N 天前
```

然后 `runtime.ts` / `report.ts` / `weekly.ts` 全部改用这些函数。

**面试可以这么讲**：「我发现容器里连续打卡会断，定位到 `toISOString()` 返回的是 UTC 日期，而『今天』用的是本地时间，两者在 UTC+8 的凌晨会差一天。抽了一个 date 工具层统一处理。」

### 兜底分析（fallback）

```ts
async function analyze(context, memories, userId) {
  try {
    const result = await completionsWithFallback("high", (entry, client, extraBody) =>
      client.chat.completions.create({
        model: entry.modelName,
        messages: [...],
        response_format: { type: "json_object" },   // ← 强制 JSON 输出
        temperature: 0.3,                            // ← 低温度，稳定输出
        max_tokens: 16384,
        ...extraBody,
      })
    );
    return parseAnalysis(result);
  } catch {
    return fallbackAnalysis(context);    // ← 纯规则兜底
  }
}
```

**`fallbackAnalysis` 是纯规则的**：

```ts
function fallbackAnalysis(ctx: LearningContext): AgentAnalysis {
  const findings = [];
  if (ctx.plans.length === 0) {
    findings.push({ category: "progress", severity: "warning", description: "还没有学习计划" });
  }
  if (plan.progress < 30 && taskStats.total > 5) {
    findings.push({ category: "deviation", severity: "warning", ... });
  }
  // ...
}
```

**「LLM 挂了也要能用」是这个设计的核心价值。** 定时任务每天早上跑，如果某天所有模型都没额度了，任务不能失败——用户还是会收到一条基于规则的提醒。

**这是「降级可用」原则的实例**，和 03 篇讲的主题一致。

### 并发控制

定时任务要处理所有用户。`cron/daily/route.ts` 里：

```ts
const CONCURRENCY = Number(process.env.AGENT_CRON_CONCURRENCY ?? 3);
const TIME_BUDGET_MS = Number(process.env.AGENT_CRON_TIME_BUDGET_MS ?? 45_000);

await forEachWithConcurrency(users, CONCURRENCY, async (user) => {
  // 处理一个用户
});
```

**为什么要限制并发？**
- 每个用户处理要调一次 LLM（2-5 秒）
- 100 个用户串行 = 200-500 秒，cron 可能超时
- 100 个用户全并发 = 100 个 LLM 请求同时发，直接触发限流 / 烧光额度

**3 是经验值。**

**为什么要时间预算？**
- 45 秒后停止启动新任务（已启动的跑完）
- 剩下的用户下次再处理
- 防止 cron 容器被 kill

**这是「批量任务」的标准设计**：并发控制 + 时间预算 + 断点续跑。

`forEachWithConcurrency` 的实现是个手写 worker pool：

```ts
async function forEachWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;        // ← 原子性的「取下一个」
      await fn(items[index]);
    }
  });
  await Promise.all(workers);
}
```

**`cursor++` 在单线程 JS 里是原子的**（因为 `await` 之前不会被抢占）。所以 N 个 worker 并发跑，每个跑到 `await` 时让出，别的 worker 取下一个。

**这个实现只有 10 行，比装个 p-limit 之类的库更直观。** 面试可以讲。

### 本轮修的预算漏洞

```ts
// 原来
completionsWithFallback("high", fn, { userId, surface: "agent-bg" })
//                                         ↑ 没有 enforce: true
```

`enforce` 字段决定「超限时抛错还是只记账」。没有它，后台任务**无限烧 token**。

对比聊天路由：

```ts
{ userId, surface: "agent", enforce: true }   // ← 有
```

**本轮补上了** `enforce: true`。同时给 `POST /api/agent/runs` 加了 `assertInteractiveUsageAllowed`——原来用户可以手动无限触发 Agent 运行。

**这类 bug 的特点**：功能都正常，但账单不受控。上线后一个月才发现账单爆炸。

---

## 第四部分：这套设计的问题（面试必问）

### 问题 1：`AgentToolCall` 表原来完全没接线

schema 里定义了这张表，有 `idempotencyKey @unique`，看起来很完善。但**全项目零写入、零读取**。

**本轮修复**：新建 `src/lib/agent/audit.ts`，在 `onStepEnd` 里记录每一次工具调用：

```ts
void recordToolCalls({
  conversationId: activeConversationId,
  stepNumber: step.stepNumber,
  calls: step.toolCalls.map(tc => ({
    toolName: tc.toolName,
    input: tc.input,
    output: result?.output,
    status: isToolError(result?.output) ? "error" : "success",
  })),
});
```

`idempotencyKey` 是 `${runId ?? conversationId}:${stepNumber}:${index}`，配合 `skipDuplicates: true`，重试时不会重复插入。

**这一步的价值**：现在能回答「上周三 AI 为什么建议我改计划」——查 `agenttoolcall` 表就知道它当时看到了什么数据。

**「为 AI 应用做全链路审计」是 2025 年非常值钱的经验。**

### 问题 2：状态机不自洽

- `console.log("Step 4/4: Execute")` 但 `const executeStepNum = 3`（`runtime.ts:767`）
- 返回值 `status` 是 LLM 的 `on_track|at_risk`，不是 run 的状态
- `AgentRun.status` 有 `"queued"` 这个值，但**永远不会出现**（两条创建路径都直接写 `"running"`）
- `AgentRun.maxSteps`（默认 12）**从未被读写**

**这些是「设计了一半」的痕迹。** 面试如果被问「你觉得这个设计有什么问题」，说这些比说「没什么问题」强一百倍。

### 问题 3：审批形同虚设

只有 `action === "create_plan"` 需要人工批准。其他操作：

- `CREATE_TASK` → 直接 `planTask.create`
- `GENERATE_REPORT` → 直接发通知
- `ADJUST_PLAN` → 直接发通知

而 `daily_analysis` / `daily_action` 这类 approval 记录**永远停在 `pending`，没有任何代码推进它们**。

**换句话说：审批表建了，但没人看。**

**正确做法**：给不可逆操作加 `needsApproval` 元数据，`executeAction` 里检查：

```ts
if (action.needsApproval) {
  await prisma.agentApproval.create({ data: { ..., status: "pending" } });
  return { status: "awaiting_approval" };
}
await doExecute(action);
```

**这是「Human-in-the-loop」的标准模式。** 面试可以讲。

### 问题 4：周报其实是日报

`generateWeeklyReport` 的实现：

```ts
export async function generateWeeklyReport(input) {
  const report = await generateDailyReport({
    ...input,
    date: `${weekStart} ~ ${weekEnd}`,     // ← 只是把日期标题换了
  });
  return report;
}
```

`dailySummaries?: string[]` 字段声明了，**但从没被填充**。

**本轮修了**：`weekly.ts` 真正按周聚合，逐天生成 `- 2026-12-01 周一：已打卡 ✅`，传给 `generateWeeklyReport`，Markdown 里也真正渲染出来。

### 问题 5：孤儿代码

- `src/components/agent/decision-timeline.tsx`（278 行）—— **没有任何页面引用**
- `src/components/agent/agent-workspace.tsx`（449 行）—— 同样没引用
- `/agent` 页面实际渲染的是 `rainforest-explorer.tsx`

**700 行写好的组件躺在仓库里没人用。** 这在个人项目里很常见（写了一半改方向了），但**面试官如果翻代码看到了会问**。

**建议**：要么接线用起来，要么删掉。留着是最差的选项。

---

## 第五部分：给这个子系统的改造路线

如果你有时间继续做，按这个顺序：

**① 把 `AgentToolCall` 用起来（已完成）**
30-40 行，为 16 个工具做全链路审计。

**② 给不可逆工具加人工确认**
约 120 行。复用 `decideAgentApproval` 的事务骨架，加 `needsApproval` 元数据。做完可以讲「Human-in-the-loop」。

**③ 把 B 套真的改成 Agent**
约 200-300 行。把 `executeAction` 从 `switch` 改成「给模型工具让它自己决定」。但要保留最大步数限制和时间预算（否则失控）。

**④ 决策闭环**
约 100 行。`runtime.ts:811` 的 `"pending"` 改成 `"executed"`，修采纳率分母，把 `decision-timeline` 挂到 `/agent` 页面。

**⑤ 后台 run 可恢复**
约 150 行。run 失败时记录失败步骤，下次从失败步骤继续而不是从头跑。

---

## 本篇要点

1. **Agent 的关键是「自己规划」，不是「调用工具」**；固定流程 + 一次 LLM 调用是 workflow
2. 本项目有真 Agent（聊天工具循环）和假 Agent（后台教练），要能分清
3. 可观测性：run / step / approval / decision 四张表，记录「为什么这么干」
4. 时区 bug：`toISOString()` 是 UTC，和本地日期比会差一天
5. 并发控制 + 时间预算 + 降级兜底，是批量 AI 任务的三件套
6. 知道自己的问题在哪（审批形同虚设、周报是日报、孤儿代码），比装完美重要

下一篇：[07-前端与实时.md](./07-前端与实时.md)
