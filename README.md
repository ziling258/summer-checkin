<h1 align="center">
  <span style="color:#ffffff;">Summer</span>
  <span style="color:#d7ef83;">Checkin</span>
</h1>

<p align="center">
  🌱 让每一次专注，都留下生长的痕迹
</p>

<p align="center">
  <strong>全栈学习成长平台</strong> · 小岛打卡 · 计划 · 专注 · AI 智能体 · 知识库 · 聊天室
</p>

<p align="center">

![Next.js](https://img.shields.io/badge/Next.js-16-black?style=for-the-badge&logo=next.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?style=for-the-badge&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)

</p>

<p align="center">
  <a href="#-功能亮点">功能亮点</a> ·
  <a href="#-截图">截图</a> ·
  <a href="#-功能总览">功能总览</a> ·
  <a href="#-快速开始">快速开始</a> ·
  <a href="#-部署docker">部署</a> ·
  <a href="#-常见问题">FAQ</a> ·
  <a href="#-路线图">路线图</a>
</p>

---

## ✨ 功能亮点

[四季自习室使用与升级说明](docs/自习室升级.md) · 多轨混音、任务计时、连签领卡、主题共学及数据导出

| 亮点 | 说明 |
|---|---|
| 🏝️ **学习小岛打卡** | 每连续实签 7 天可领取 1 张补签卡，累计专注解锁岛屿装饰，热力图按学习强度着色 |
| 🤖 **AI 原生智能体** | 分析学习数据生成个性化计划、文档自动拆任务、长期记忆、每周学习报告 |
| 🔑 **用户自带 API** | 每个用户填自己的 OpenAI 兼容端点（Key 加密入库），部署方不承担任何 AI 费用 |
| 📚 **知识库 RAG** | 上传 md / pdf / docx / txt，向量检索后基于你的文档回答 |
| 💬 **实时聊天室** | WebSocket 群聊，支持引用回复，`@AI` 唤起 AI 伙伴流式回复（Markdown / 代码高亮）|
| 🌿 **多场景主题 + 环境音** | 春樱、夏雨、秋枫、冬雪可互动，四季各有独立环境声和原创配乐，默认静音 |
| 📊 **个人统计主页** | 专注时长趋势、年度打卡热力图、最佳科目，进步一目了然 |

## 📸 截图

<p align="center">
  <img src="public/seasons/preview.webp" width="85%" alt="产品进入页" />
  <br/>
  <em>春樱溪畔 · 轻点湖面泛起涟漪</em>
</p>

## 🧩 功能总览

> 主导航：**小岛** · **计划** · **阅读** · **主页**（个人统计），全局入口含聊天室、智能体、通知铃、音量与环境音。

### 🏝️ 小岛（每日打卡）
- 进入 3D 学习小岛，点按钮记录今日打卡与心情；场景随氛围切换
- 连续打卡天数、最长连续、累计时长驱动岛屿成长
- 年度日历热力图，坚持足迹一目了然

### 📋 计划与任务
- 任务制进度：`已完成任务 / 总任务`，计划、任务、打卡三方联动
- **文档工作室**：Markdown 撰写计划文档，AI 按文档自动拆分任务
- **今日待办**：独立待办清单，AI 智能体可直接增删改查

### 🍅 专注与沉浸
- 番茄钟专注（可自定义时长，默认 25+5），完成自动写入学习记录
- 沉浸模式：全屏无干扰界面，时间 / 鼓励语纯净展示
- 专注时长趋势、日均学习等数据进入个人统计主页

### 🤖 AI 智能体
- 学习计划工作流：先分析学习数据，再生成个性化计划（关键步骤请求确认）
- 文档自动拆解为任务，知识库向量检索 + 基于文档回答
- 长期记忆：AI 自动提取用户偏好注入上下文
- 通知中心：每日总结、每周报告、进度提醒（每日去重）

### 💬 多人聊天室
- WebSocket 实时群聊：所有在线用户共享一条消息流，在线人数实时广播
- **引用回复**：对任意消息回复，对方收到「某某某回复了你」的滚动感知提醒
- `@AI` 唤起 AI 伙伴流式回复，内置「温柔宝」「嘴欠宝」两种人格，支持 Markdown 与代码高亮
- 独立 WebSocket sidecar 进程承载，握手期 Cookie 鉴权，心跳保活 + 断线清理
- AI 以虚拟用户身份入群，读取最近群聊上下文后流式回推，用 @ 你的那位用户自己的 API Key 与模型，并做 token 记账 / 限流

### 👤 账号与头像
- Better Auth 注册 / 登录 / 会话管理
- 头像阿里云 OSS 预签名直传，**历史头像可一键回滚**

### ✨ 其他体验
- 首页或自习室切换春夏秋冬。移动指针会带动景深和花瓣、雨丝、落叶或雪花，轻点湖面泛起涟漪。
- 「声音与动效」里可以分别调节环境声和背景音乐，默认关闭播放。打开时环境声默认为 18%，音乐为 12%，切换标签页会暂停。偏好保存在当前浏览器。
- 动效默认遵循系统的「减少动态效果」，可随时手动关闭。文档工作室另保留四种纯色主题。
- 资源位于 `public/seasons/`，每季一张 WebP 背景和缩略图、两条本地循环 MP3。背景使用 imagegen 生成，器乐与自然声由 Sound 生成，配乐经过降噪和响度调整。
- 首次使用新手引导，带游标逐步介绍核心入口
- 连续操作体验打磨：沉浸聚焦、场景切换动效、3D 岛屿

## 🛠 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Next.js 16（App Router）、React 19、TypeScript、Tailwind CSS v4 |
| 3D / 动效 | Three.js（react-three-fiber）、GSAP、Motion（按需动态加载）|
| 后端 | Next.js API Routes、AI SDK、Prisma ORM |
| 数据库 | PostgreSQL 16 + pgvector（向量检索）、Prisma |
| AI | **用户自带** OpenAI 兼容端点（BYOK）：每个用户在设置页填地址 / 模型名 / Key，AES-256-GCM 加密入库；向量化固定走本地 bge 容器 |
| 实时 | WebSocket（`ws`）独立 sidecar 进程 |
| 文件存储 | 阿里云 OSS（头像预签名直传）|
| 可视化 | 自绘热力图 / 统计条（无第三方图表库）|

## 🏗 架构概览

```
浏览器
  │
  ├─ HTTP/HTTPS ──► Nginx（反向代理）
  │                    ├─ /            → Next.js 应用（:3000）
  │                    └─ /ws          → WebSocket sidecar（:3001）
  │
  ├─ 头像上传 ──► 阿里云 OSS（预签名直传，不经应用服务器）
  │
  └─ WebSocket ─────► server/index.ts（聊天室 + AI 流式回复）
                         │
                         ├─ Prisma ──► PostgreSQL 16
                         │
                         └─ Embedding ──► embedding 容器（bge-small-zh-v1.5，:8765）
```

- **Next.js 应用**：页面、API、AI 智能体、知识库
- **WebSocket sidecar**（`server/`）：独立进程，承载多人聊天室与 AI 流式回复
- **PostgreSQL**：主数据 + 文档分块（embedding 以 jsonb 存储，检索在应用内做余弦排序）
- **embedding 容器**：本地向量化服务，OpenAI 兼容接口，知识库上传与检索都走它
- **OSS**：头像对象存储，浏览器直传，应用只签发预签名 URL

## 🚀 快速开始

### 环境要求

| 依赖 | 版本 |
|---|---|
| Node.js | 18+ |
| PostgreSQL | 16（建议 `pgvector/pgvector` 镜像，向量检索需要 pgvector 扩展）|

### 本地开发

```bash
# 1. 安装依赖
npm install

# 2. 配置环境变量
cp .env.example .env   # 填入真实 API Key 与数据库地址

# 3. 生成 Prisma Client
npx prisma generate

# 4. 初始化数据库（建表 + 写入引导模板等种子数据）
npx prisma db push
npx prisma db seed

# 5. 启动（两个进程）
npm run dev        # Next.js 前端（:3000）
npm run ws:dev     # WebSocket sidecar（:3001，聊天室 + AI 依赖它）
```

> **数据库升级**：本项目使用手写 SQL 迁移，见 `prisma/*.sql`，已有数据库按需执行对应文件。

## 🔑 环境变量

> **关于 AI 的 Key**：对话模型与 Key **不是**环境变量，而是每个用户在
> 「主页 → API 设置」里自己填的（地址 + 模型名 + Key，任何 OpenAI 兼容服务都行）。
> 服务端用 AES-256-GCM 加密后存进 `userapiconfig` 表，密钥由 `BETTER_AUTH_SECRET` 派生。
> 没配置的用户点开 AI 功能会被引导去设置页。详见 [docs/11-用户自带API.md](docs/11-用户自带API.md)。

| 变量 | 说明 |
|---|---|
| `DATABASE_URL` | PostgreSQL 连接串 |
| `POSTGRES_PASSWORD` | 容器内 Postgres 密码（须与 `DATABASE_URL` 中的一致）|
| `TZ` | 容器时区（默认 `Asia/Shanghai`；不设会让打卡归属、额度重置、周报星期整体偏 8 小时）|
| `LOCAL_EMBEDDING_BASE_URL` | 本地向量服务地址（默认 `http://embedding:8765/v1`）|
| `EMBEDDING_MODEL` | 本地向量模型名（默认 `bge-small-zh-v1.5`，512 维）|
| `AI_TOKEN_LIMIT` | 每用户每日 token 上限（0 = 不限，默认 200000）——这是给用户自己的刹车，防止意外刷穿余额 |
| `ALLOW_SIGNUP` | 自助注册开关（默认 `false`；无邮件服务无法验证邮箱，开号用脚本）|
| `KNOWLEDGE_MAX_DOCS` / `KNOWLEDGE_MAX_CHARS` | 知识库每用户配额（默认 100 篇 / 500 万字）|
| `WS_PORT` | WebSocket sidecar 端口（默认 3001）|
| `BETTER_AUTH_SECRET` | 会话签名密钥（`openssl rand -base64 32`）**同时用作 API Key 加密的密钥派生源**，换过之后旧密文失效，用户需要重填 Key |
| `BETTER_AUTH_URL` | 登录回调地址（部署时 = 公网访问地址，不带端口）|
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Server Actions 加密密钥（`openssl rand -hex 32`）|
| `OSS_ACCESS_KEY_ID` / `SECRET` | 阿里云 OSS 凭证（头像直传）|
| `OSS_BUCKET` / `REGION` / `PUBLIC_BASE_URL` | OSS Bucket 配置 |
| `CRON_SECRET` | agent 定时接口 Bearer 鉴权（服务器本地维护，勿整包覆盖 .env）|
| `AGENT_CRON` / `BACKUP_CRON` | 调度容器的 cron 表达式（默认每天 08:00 / 03:30，按 Asia/Shanghai）|
| `AGENT_CRON_CONCURRENCY` / `AGENT_CRON_TIME_BUDGET_MS` | 每日 Agent 批量跑的并发数与时间预算（默认 3 / 45000）|

## 📁 项目结构

```
├── src/
│   ├── app/                 # App Router 页面与 API 路由
│   │   ├── (auth)/          # 登录 / 注册
│   │   ├── (dashboard)/     # 小岛 / 计划 / 阅读 / 统计主页
│   │   ├── agent/           # AI 智能体页
│   │   └── api/             # 后端接口（chat / ai / knowledge / plans…）
│   ├── components/          # UI 组件（聊天室 / 专注室 / 智能体 / 统计 / 岛屿…）
│   ├── lib/                 # 业务逻辑、AI 工具、RAG 检索、记忆、用量
│   ├── context/             # 全局状态（场景 / 引导）
│   └── styles/ types/       # 全局样式、共享类型
├── server/                  # WebSocket sidecar（聊天室 + AI 流式回复）
├── prisma/                  # Schema、种子数据、SQL 迁移
├── scripts/                 # 部署、文档提取、重置密码等工具
└── nginx/                   # 反向代理配置
```

## 🧰 内置脚本工具

| 脚本 | 用途 |
|---|---|
| `scripts/create-user.ts` | 管理员创建账号（自助注册关闭后的开号入口）|
| `scripts/reset-password.ts` | 管理员重置用户密码（scrypt 与 Better Auth 兼容）|
| `scripts/scheduler.sh` | 调度容器入口：每日 Agent / 数据库备份（也可手动 `agent` / `backup`）|
| `scripts/extract_pdf.py` / `extract_docx.py` | 知识库 PDF / Word 文本提取 |
| `scripts/deploy.sh` | Docker 镜像构建与上传部署 |
| `scripts/server-setup.sh` | 新服务器初始化（装 Docker / 开端口）|

## 🗄 数据模型

29 张表，按模块分组：

| 模块 | 表 |
|---|---|
| 用户与认证 | `user` · `session` · `account` · `avatarchange`（头像历史）|
| 学习核心 | `plan` · `plantask` · `todo` · `checkin` · `studyrecord` |
| AI 智能体 | `agentrun` · `agentstep` · `agentapproval` · `agentdecision` · `agenttoolcall` · `usermemory` · `aihistory` · `conversation` · `conversationmessage` · `agentschedule` |
| 聊天室 | `chatmessage` |
| 知识库 / 文档 | `document` · `documentchunk` · `knowledgedoc` · `plantemplate` · `documenttemplate` |
| 其他 | `notification` · `tokenusage` |

> 完整字段见 `prisma/schema.prisma`。

## 🐳 部署（Docker）

```bash
# 一键部署（前端 + WebSocket + PostgreSQL + 向量服务 + 调度 + Nginx）
docker compose up -d --build
```

- 需提供 AI 对话、Better Auth、OSS 等环境变量（见上文表格）
- `BETTER_AUTH_URL` 设置为服务器的公网地址（不含端口，走 Nginx 80）
- 首次部署后需初始化数据库：`prisma db push` + `prisma db seed`
- 生产环境注意：修改 `docker-compose.yml` 中 PostgreSQL 默认密码；容器内置 Python 用于 PDF / Word 文本提取

### 账号：自助注册默认关闭

站点没有配置邮件服务，无法验证邮箱，因此 `emailAndPassword.disableSignUp` 默认开启
（`ALLOW_SIGNUP=false`）。`/register` 页面会直接提示「注册暂未开放」，接口层同样拒绝。

开号用脚本（密码哈希调用 `better-auth/crypto`，与登录校验同一套实现）：

```bash
# 服务器上（容器内执行）
docker exec summer-checkin-app node node_modules/tsx/dist/cli.mjs \
  /app/scripts/create-user.ts alice@example.com 'Passw0rd!' Alice

# 重置密码
docker exec summer-checkin-app node node_modules/tsx/dist/cli.mjs \
  /app/scripts/reset-password.ts alice@example.com 'NewPassw0rd!'
```

需要临时开放注册时，`.env` 里设 `ALLOW_SIGNUP=true` 并重建 app 容器。

### 定时任务与备份（scheduler 容器）

`scheduler` 容器（`Dockerfile.cron`，alpine + curl + pg_dump）内置 crond，按 `Asia/Shanghai` 执行两件事：

| 任务 | 默认时间 | 行为 |
|---|---|---|
| 每日 Agent | 每天 08:00 | `GET /api/agent/cron/daily`（带 `CRON_SECRET`），跑后台四阶段任务 |
| 数据库备份 | 每天 03:30 | `pg_dump -Fc` 写入 `backup_data` 卷，保留最近 7 份 |

```bash
docker compose logs -f scheduler                 # 看触发与结果
docker compose exec scheduler /scheduler.sh agent   # 手动触发一次 Agent
docker compose exec scheduler /scheduler.sh backup  # 手动备份一次
```

恢复备份（会覆盖当前库，谨慎）：

```bash
docker compose exec -T postgres pg_restore -U postgres -d summer_checkin --clean --if-exists \
  < <(docker compose exec -T scheduler sh -c 'cat /backup/<文件名>.dump')
```

### 知识库向量化（embedding 容器）

知识库的「上传 → 切分 → 向量 → 入库 → 对话检索」由 `embedding` 容器提供向量，
模型是 `BAAI/bge-small-zh-v1.5`（ONNX，512 维，中文优化），用 onnxruntime 在容器内推理：

- 不需要任何 API key，不消耗外部额度，断网也能跑
- 模型在镜像构建期下载并打包进镜像（默认走 `hf-mirror.com`，可用 `--build-arg HF_ENDPOINT=` 覆盖），
  容器启动约 1 秒即可就绪，不依赖运行时网络
- 没有 CUDA，纯 CPU 推理，单条约 20ms

```bash
docker compose logs -f embedding        # 看模型加载与推理日志
docker compose exec embedding python -c \
  "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8765/health').read().decode())"
```

向量化固定走本地容器，不跟随用户的对话配置：不同厂商的向量维度不同（512 / 1024 / 1536），
一旦混用，余弦相似度会因长度不等直接返回 0，检索会「不报错但什么都搜不到」。
所以 `EMBEDDING_MODEL` 只允许在同一个本地模型目录内换（仍是 512 维），换掉之后需要清空
`documentchunk` 重新上传。

## ❓ 常见问题

**忘记密码了怎么办？**
管理员用 `scripts/reset-password.ts` 重置，无需邮件服务，几秒搞定。

**为什么数据库里密码是一串看不懂的字符？**
那是 scrypt 密码哈希（`盐:哈希`），不是明文。密码不可逆，泄露数据库也推不出原密码——这是安全设计。

**纯 HTTP 访问时聊天室发不出消息？**
`crypto.randomUUID()` 只在 HTTPS / localhost（安全上下文）可用，代码已做兜底。长期建议上 HTTPS。

**知识库上传 PDF / Word 报"文本提取失败"？**
容器内置了 Python + PyPDF2 + python-docx，确认部署的镜像包含这些依赖。

**知识库上传成功，但对话里搜不到内容？**
按顺序查三件事：
1. `docker compose ps embedding` 是否 healthy —— 模型没加载完时上传会明确报错，不会静默成功；
2. `docker compose logs embedding` 是否出现 `dim=512`：
3. 如果换过 `EMBEDDING_MODEL`，旧向量的维度与新模型不一致，余弦相似度会恒为 0。
   清空 `documentchunk` 后重新上传即可。

**AI 功能提示"还没有配置自己的 API"？**
去「主页 → API 设置」填你的接口地址、模型名和 Key。任何兼容 OpenAI 协议的服务都行，
填完点「测试连接」当场验一次。Key 加密存在你自己账号下，管理员也看不到明文。

## 🗺 路线图

- [ ] HTTPS 上线（需配置域名 + Let's Encrypt 证书）
- [ ] 忘记密码自助流程（邮件链接重置，需接入 SMTP）
- [ ] 数据库定期自动备份
- [x] 春夏秋冬互动背景与专属环境声、配乐

## 🙏 致谢

- [Next.js](https://nextjs.org) · [React](https://react.dev) · [Tailwind CSS](https://tailwindcss.com)
- [Prisma](https://www.prisma.io) · [PostgreSQL](https://www.postgresql.org) · [pgvector](https://github.com/pgvector/pgvector)
- [Better Auth](https://better-auth.com) · [AI SDK](https://ai-sdk.dev) · [Three.js](https://threejs.org) · [Motion](https://motion.dev)

## 📄 License

[MIT](./LICENSE)
