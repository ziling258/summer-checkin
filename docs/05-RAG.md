# 05 · RAG（检索增强生成）

RAG = Retrieval-Augmented Generation，检索增强生成。

一句话：**让大模型能「查资料」再回答，而不是只靠训练时的记忆。**

---

## 第一部分：为什么需要 RAG

### 大模型的三个局限

**① 知识有截止日期**
模型训练数据到某个时间点就停了，之后的事它不知道。

**② 不知道你的私有数据**
你上传的笔记、你的学习计划，模型训练时根本没看过。

**③ 会「幻觉」**
问它一个它不知道的事，它不会说「我不知道」，而是**编一个听起来很合理的答案**。这是大模型的固有缺陷，叫 hallucination。

### RAG 怎么解决

```
用户问："我的数据结构笔记里讲了什么排序算法？"
  ↓
① 检索：在用户的文档里搜「排序算法」相关的段落
  ↓
② 增强：把搜到的段落塞进 prompt
  ↓
③ 生成：模型基于这些真实资料回答
```

**关键**：模型回答的是**你给它的资料**，不是它的记忆。所以：
- 时效性问题解决（资料是最新的）
- 私有数据问题解决（资料是你的）
- 幻觉大幅减少（有据可依）

### RAG vs 微调（Fine-tuning）

| | RAG | 微调 |
|---|---|---|
| 改数据 | 传个文档就行 | 要重新训练 |
| 成本 | 低（只花检索 + 一次对话） | 高（要 GPU） |
| 时效性 | 实时 | 训练完就固定 |
| 适合 | 事实查询、私有文档 | 改变说话风格、特定任务格式 |

**给个人项目加「知识」几乎永远选 RAG。**

---

## 第二部分：向量是什么

这是 RAG 最核心的概念，必须搞懂。

### 一句话

**向量是一串数字，用来表示一段文字的意思。**

### 具体例子

「猫」→ `[0.23, -0.51, 0.88, ..., 0.12]`（512 个数字）
「狗」→ `[0.25, -0.48, 0.85, ..., 0.15]`（512 个数字）
「汽车」→ `[-0.71, 0.33, 0.02, ..., -0.44]`（512 个数字）

**规律**：「猫」和「狗」的向量很接近，「猫」和「汽车」差很远。

**这就是「语义相似」的数学表示。** 不需要词表、不需要同义词库，模型自己学到了「猫和狗都是动物」这件事。

### 怎么算出来的

用一个**嵌入模型**（embedding model）。本项目用的是 `bge-small-zh-v1.5`：

```
文本 "数据结构是一门学科"
  ↓
tokenizer → [101, 6821, 3793, ...] （token id）
  ↓
ONNX 模型（一个神经网络）
  ↓
输出 512 个浮点数（每个 token 一个向量）
  ↓
取第一个 token（[CLS]）的向量
  ↓
L2 归一化（把长度变成 1）
  ↓
[0.023, -0.051, 0.088, ..., 0.012]   ← 最终结果
```

**为什么是 512 维？** 模型的输出维度是设计时定死的。`bge-small` 是 512，`bge-large` 是 1024，OpenAI 的 `text-embedding-3-small` 是 1536。**维度越高的模型通常越准，但也越慢越占地方。**

### 怎么算「相似」

**余弦相似度**（cosine similarity）：

```
similarity = (A · B) / (|A| × |B|)
```

- `A · B` = 点积 = 对应位置相乘再相加
- `|A|` = 向量长度 = 各元素平方和开根号

结果范围 **-1 到 1**：
- `1` = 方向完全一样（意思相同）
- `0` = 垂直（无关）
- `-1` = 方向相反（意思相反）

**为什么用余弦而不是欧氏距离？** 因为余弦只看**方向**，不看**长度**。文字的长短不应该影响语义相似度——「猫」和「猫是一种可爱的小动物」应该很像。

### 关键细节：L2 归一化让余弦变成点积

如果把向量都归一化成单位长度（`|A| = |B| = 1`），那么：

```
cosine = (A · B) / (1 × 1) = A · B
```

**余弦相似度退化成点积。** 少两次开方、一次除法。

本地服务在生成向量时就做了 L2 归一化（`server.py` 里的 CLS pooling 之后），所以理论上可以直接点积。**但本项目的 `cosineSimilarity` 函数仍然做了完整计算**——因为库里可能有历史数据没归一化干净。这是防御性编程。

### 这个项目最大的隐患

```ts
// src/lib/rag/retriever.ts:26
if (a.length !== b.length) return 0;
```

**维度不一致直接返回 0，不报错、不告警、不 log。**

后果：如果你先用了本地模型（512 维）入库，后来改成阿里云（1024 维）重传，那条新文档永远搜不到——相似度恒为 0，而且**完全没有提示**。

代码里 `src/lib/model-pool.ts` 有一大段注释专门说这事：

> 不跨 provider 做降级链，因为维度不同（512 vs 1024）会让余弦相似度全返回 0，检索「静默全失配」——不报错但什么都搜不到；换 provider 必须清空 documentchunk 重新入库。

**这个「知道隐患在哪、为什么这么设计」的故事，比代码本身更有价值。**

---

## 第三部分：文档怎么切片

### 为什么要切

- 模型输入有长度上限（bge-small 是 512 token）
- 整篇文档一个向量，语义会被「平均掉」，搜什么都像
- 切片越小，检索越精确

### 但切太小也有问题

- 一个块只有一句话，缺少上下文
- 检索到「它增加了 20%」，不知道「它」是什么

**所以要找个平衡点。** 本项目用 **500 字 + 50 字重叠**。

### 具体算法

`src/lib/rag/chunk.ts` 的 `splitText(text, chunkSize = 500, overlap = 50)`：

**第一步：按空行切段**

```ts
const paragraphs = text.split(/\n{2,}/);
```

`\n{2,}` 表示「两个及以上换行」。这是 Markdown / 纯文本里「段落」的标准分界。

**为什么先按段落切？** 因为段落是天然的语义单元。硬切 500 字会把一句话砍断。

**第二步：短段落直接成块**

```ts
if (para.length <= chunkSize) {
  chunks.push(para);    // 整段直接作为一个块
  continue;
}
```

**注意：这里不合并相邻的短段落。** 一个 20 字的段落就单独成块。

**这是个可以改进的点**：太短的块信息量少，检索出来用处不大。更好的做法是「贪心合并到接近 500 字」。

**第三步：长段落用滑动窗口**

```ts
let start = 0;
while (start < para.length) {
  let end = Math.min(start + chunkSize, para.length);
  
  // 尝试在句号处对齐
  if (end < para.length) {
    const slice = para.slice(start, end);
    const lastPunct = Math.max(
      slice.lastIndexOf("。"), slice.lastIndexOf("？"), slice.lastIndexOf("！"),
      slice.lastIndexOf("."), slice.lastIndexOf("?"), slice.lastIndexOf("!")
    );
    if (lastPunct > chunkSize * 0.6) {   // 只有够靠后才采纳
      end = start + lastPunct + 1;
    }
  }
  
  chunks.push(para.slice(start, end));
  start = end - overlap;                  // 回退 50 字做重叠
  if (start <= 0) start = 1;              // 防止死循环
}
```

**两个细节值得注意：**

**① `lastPunct > chunkSize * 0.6`**

如果不加这个限制，假设这 500 字里只有一个句号在第 10 个字符，那切成 11 个字的块就太碎了。**只有句号在 60% 之后才采纳**，保证块不会太小。

**② `start = end - overlap`**

下一次从「这次结束位置往前 50 字」开始。这样相邻两块有 50 字重叠。

**图上画一下：**

```
原文:  AAAA...AAAA。BBBB...BBBB。CCCC...CCCC
        [------块1 (500字)------]
                    [------块2 (500字)------]
                    ↑重叠50字
```

被切断处那句话，在块 1 的结尾和块 2 的开头都完整出现。

### Markdown 的特殊处理

`splitMarkdown(text, maxChunkSize = 800)`：

```ts
const sections = text.split(/\n(?=## )/);
```

按二级标题（`## `）切分。

**为什么只认 `##`？** 因为：
- `#` 是文档标题（只有一个）
- `##` 是章节（这是主要的语义边界）
- `###` 是子章节（切太细了）

切完如果某节超过 800 字，保留标题行，正文交给 `splitText` 再切，然后给每块都拼回标题：

```ts
const bodyChunks = splitText(body, maxChunkSize, 50);
return bodyChunks.map(c => `## ${title}\n\n${c}`);
```

**为什么每块都要带标题？** 因为检索出来一个块，模型得知道「这是哪一节的」。只看到「它增加了 20%」根本不知道在说什么。

**这个技巧叫「上下文增强」**（contextual retrieval），是 2024 年很火的一个改进方向。

### 一个隐含的问题

`maxChunkSize = 800` 字，但 bge-small 的上限是 **512 token**。

中文大概 1 字 ≈ 1-1.5 token，800 字 ≈ 800-1200 token，**远超 512**。

结果：超出部分被**静默截断**。`server.py` 里：

```python
self.tokenizer.enable_truncation(max_length=512)
```

**不报错，直接截。** 所以一个 800 字的 Markdown 块，只有前 400-500 字真的被向量化了，后面的内容是「检索不到的」。

**这是个真实的 bug**，值得在简历/面试里说：「我发现 Markdown 分块上限是 800 字但模型输入上限是 512 token，超出部分被静默截断，打算改成 token 感知的分块。」

---

## 第四部分：检索

### SQL 查询

`src/lib/rag/retriever.ts`：

```ts
const sql = `
  SELECT id, "userId", "sourceName", "sourceType", "chunkIndex", content, "createdAt", "embedding"
  FROM documentchunk
  WHERE ${conditions.join(" AND ")}
  ORDER BY "createdAt" DESC
  LIMIT 1000
`;
```

`conditions` 初始是 `"embedding" IS NOT NULL`，可选加 `"userId" = $1` 和 `"sourceName" = $2`。

**值是参数绑定的**（`$1`、`$2`），字符串只是拼接了固定的条件片段。所以没有 SQL 注入风险。

**但三个性能问题：**

**① `LIMIT 1000` 硬编码**

如果用户有 5000 条切片，按 `createdAt DESC` 只取最新 1000 条。**超过 1000 条的旧文档，永远搜不到。**

**这是「功能性 bug」，不是性能问题。** 用户传了 50 篇文档，其中第 1 篇永远搜不出来，而且没有任何提示。

**② 全表扫描**

没有向量索引，数据库只能一行行扫。

**③ 全部数据传到 Node**

1000 条 × 每条 512 个浮点数（约 4KB JSON）≈ **4MB 数据**。每次检索都要把这 4MB 从数据库传到 Node 进程。高并发时这是巨大的内存和网络开销。

**正确做法**（02 篇说过的）：

```sql
CREATE EXTENSION vector;
-- 把 embedding 列改成 vector(512) 类型
CREATE INDEX ON documentchunk USING hnsw (embedding vector_cosine_ops);
-- 检索
SELECT *, 1 - (embedding <=> $1) AS similarity
FROM documentchunk
WHERE "userId" = $2
ORDER BY embedding <=> $1
LIMIT 5;
```

这样数据库自己做索引查找，只传 5 条结果回 Node。**P95 从几百毫秒降到几毫秒，数据量从 4MB 降到 20KB。**

### 在 Node 里算相似度

```ts
const scored = rows.map(row => {
  const emb = parseEmbedding(row.embedding);
  return { ...row, similarity: cosineSimilarity(queryVec, emb) };
});
scored.sort((a, b) => b.similarity - a.similarity);
return scored.slice(0, topK);
```

`parseEmbedding` 要做兼容处理，因为 `jsonb` 字段读出来可能是各种形态：

```ts
// 可能是：number[] / JSON 字符串 / {value: []} / {data: []} / {0: 1, 1: 2, ...}
function parseEmbedding(raw: unknown): number[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") return JSON.parse(raw);
  if (raw && typeof raw === "object") {
    if ("value" in raw) return raw.value;
    if ("data" in raw) return raw.data;
    return Object.values(raw);
  }
  return [];
}
```

**为什么要写这么多种？** 因为 `jsonb` 的类型是 `Unsupported`，Prisma 不知道它是什么，返回的可能是任何东西。**这是用 `Unsupported` 类型的代价。**

### 「重排」——本项目的一个真实降级

代码里有一个 `rerank()` 函数（`src/lib/rag/client.ts:72`）：

```ts
export async function rerank(query: string, documents: string[]) {
  const scores = await embedTexts([query, ...documents]);
  const queryVec = scores[0];
  return {
    indices: documents.map((_, i) => i).sort((a, b) =>
      cosineSimilarity(queryVec, scores[b + 1]) - cosineSimilarity(queryVec, scores[a + 1])
    ),
    scores: ...,
  };
}
```

**看出问题了吗？** 它是把 query 和每个文档**再 embed 一次**，然后用**同一个余弦公式**排序。

但检索阶段（`searchSimilarChunks`）用的也是余弦公式。所以：

**重排后的顺序和重排前一模一样。** 唯一的效果是多花了一次 21 条文本的 embedding 请求。

代码里有一句注释很诚实：

> 之前依赖 Python 微服务的 bge-reranker，现在改为余弦

**这说明它原来是真的重排（用 cross-encoder 模型），后来为了简化改成了假的重排。**

**什么是真的重排？** Cross-encoder 模型（比如 `bge-reranker-base`）把 query 和文档**拼在一起**输入模型，输出一个「相关性分数」。因为它能看到两边的每一个词，所以比「分别算向量再比」准得多。

- `bge-small`（bi-encoder）：query 和文档分开算向量 → 快，但精度低
- `bge-reranker`（cross-encoder）：query 和文档拼一起算 → 慢（每个候选都要跑一次模型），但精度高

**标准架构是两段式**：用 bi-encoder 从 10000 条里粗排取 20 条（快），再用 cross-encoder 从 20 条里精排取 5 条（准）。

**本项目现在是「只有第一阶段，第二阶段是假的」。**

### 另一个 bug：分数取错了下标

```ts
// src/lib/rag/search.ts 原来的代码
score: rerankScores[rerankResult.indices[i]] ?? 0
```

`indices[i]` 是「第 i 名的文档在原始数组里的下标」，用它去索引**已经排好序的** `rerankScores` 数组——**张冠李戴**。

应该是 `rerankScores[i]`。

**本轮修了**：

```ts
const picked = rerankResult.indices.slice(0, finalTopN).map((idx, rank) => ({
  chunk: recalled[idx],
  score: rerankResult.scores[rank] ?? 0,
}));
```

**这个 bug 的危害**：检索结果本身是对的（顺序对），但返回给 AI 的「相关度分数」是乱码。AI 看到「这段相关度 0.12」可能会忽略它，其实真实分数是 0.85。

**这是「数据正确但元数据错误」的典型**——测试只看结果顺序发现不了。

---

## 第五部分：整个 RAG 流程串起来

```
【离线：上传时】

用户上传 PDF
  ↓
Python PyPDF2 抽文本
  ↓
splitText(text, 500, 50)
  ↓
["块1", "块2", ..., "块N"]
  ↓
embedTexts()  ← 每 10 条一批
  ↓
本地 ONNX bge-small 服务 → 512 维向量
  ↓
$transaction([deleteMany 旧块, INSERT 新块 × N])
  ↓
存进 documentchunk 表（embedding 列是 jsonb）

【在线：提问时】

用户："我的笔记里讲了什么排序算法？"
  ↓
模型决定调用 searchKnowledgeBase 工具
  ↓
embedText("我的笔记里讲了什么排序算法？") → 512 维向量
  ↓
SELECT ... FROM documentchunk WHERE userId = ? LIMIT 1000
  ↓
1000 条全拉到 Node
  ↓
逐条算余弦相似度（JS 循环）
  ↓
排序，取前 20 条（recallTopK）
  ↓
"重排"（假的：再 embed 一次再排序）
  ↓
取前 5 条（finalTopN）
  ↓
拼成文本塞进工具返回值
  ↓
模型看到这 5 段内容，基于它们回答
```

---

## 第六部分：怎么衡量 RAG 好不好

这是**简历上最稀缺的能力**——大部分人只会说「我做了个 RAG」，说不出「它多好」。

### 三个指标

**① Recall@K（召回率）**

> 在应该被检索到的文档里，前 K 条里找回了多少。

例子：有 10 篇真正相关的文档，前 5 条里找到了 4 篇 → Recall@5 = 40%

**② MRR（Mean Reciprocal Rank，平均倒数排名）**

> 第一个正确答案排在第几名，取倒数的平均。

- 排第 1 → 1.0
- 排第 2 → 0.5
- 排第 5 → 0.2
- 没找到 → 0

3 个问题的结果：1, 1, 3 → MRR = (1 + 1 + 0.333) / 3 = 0.778

**③ P95 延迟**

> 95% 的请求在这个时间内返回。

比平均值可靠——平均值会被少数极快/极慢的请求扭曲。

### 怎么建评测集

**最小可行方案**（半天就能做，代码约 120 行）：

1. 准备 **20 个问题**
2. 人工标注每个问题的「正确答案在哪个 chunk」
3. 写个脚本跑一遍，算 Recall@5 / MRR / P95
4. 改代码后再跑一遍，对比

```ts
// scripts/eval-rag.ts 的大致结构
const cases = [
  { question: "栈和队列的区别", expectedChunkIds: ["c1", "c7"] },
  { question: "快速排序的时间复杂度", expectedChunkIds: ["c12"] },
  // ... 18 个
];

let hits = 0, rr = 0;
const latencies = [];

for (const c of cases) {
  const t0 = Date.now();
  const results = await searchKnowledge(c.question, userId, { finalTopN: 5 });
  latencies.push(Date.now() - t0);

  const firstHit = results.findIndex(r => c.expectedChunkIds.includes(r.chunkId));
  if (firstHit >= 0) {
    hits++;
    rr += 1 / (firstHit + 1);
  }
}

console.log(`Recall@5: ${(hits / cases.length * 100).toFixed(1)}%`);
console.log(`MRR: ${(rr / cases.length).toFixed(3)}`);
console.log(`P95: ${p95(latencies)}ms`);
```

**这 120 行代码的价值，超过项目里任何一个功能。** 因为它把「我觉得效果还行」变成「Recall@5 从 62% 提升到 89%」。

**面试时这句话的杀伤力**：

> 我给 RAG 建了一个 20 题的评测集，初始 Recall@5 是 62%。分析错误案例发现主要问题是分块过大导致语义稀释，改成 300 字重叠 80 字之后提升到 79%；又加了关键词混合召回，到 89%。

**没有任何面试官会不让你过。**

---

## 本篇要点

1. 向量 = 用一串数字表示语义；余弦相似度算「方向接近程度」，范围 -1~1
2. 分块 500 字重叠 50 字；Markdown 按 `##` 切并保留标题（上下文增强）
3. **维度不一致会静默返回 0** —— 本项目最大的隐患，必须能讲清楚
4. 检索是「全表拉 1000 条到 Node 算余弦」，`LIMIT 1000` 是个功能性 bug
5. 重排是假的；正确架构是 bi-encoder 粗排 + cross-encoder 精排
6. 用 Recall@5 / MRR / P95 量化 RAG 效果——这是最稀缺的能力

下一篇：[06-Agent子系统.md](./06-Agent子系统.md) —— 项目里其实有两套 Agent。
