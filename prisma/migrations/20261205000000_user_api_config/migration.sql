-- ============================================================
-- 用户自带 API Key（BYOK）
--
-- 背景：改造前模型池从 process.env 读 DEEPSEEK_API_KEY / ALIYUN_API_KEY，
-- 所有访问者共用部署方的一份额度。现在每个用户填自己的 OpenAI 兼容端点。
--
-- 设计要点：
--   1. 独立成表而不是加在 "user" 上 —— "user" 是 better-auth 的会话主体，
--      session.user 会随 getSession() 一路带到客户端；独立表保证没有任何
--      路径把密文（更别说明文）返回给浏览器。
--   2. apiKeyCipher 只存密文（AES-256-GCM，格式 v1:iv:tag:ciphertext），
--      密钥由 BETTER_AUTH_SECRET 派生，见 src/lib/crypto.ts。
--      keyHint 只存末四位，用于界面回显"已配置 sk-****abcd"。
--   3. userId 直接作主键：一个用户只有一个对话端点。
--   4. 级联删除：用户注销时配置跟着走，不留孤儿密文。
-- ============================================================

CREATE TABLE "userapiconfig" (
    "userId"            TEXT        NOT NULL,
    "baseUrl"           TEXT        NOT NULL,
    "model"             TEXT        NOT NULL,
    "apiKeyCipher"      TEXT        NOT NULL,
    "keyHint"           TEXT        NOT NULL,
    "disableThinking"   BOOLEAN     NOT NULL DEFAULT false,
    "sendReasoningEffort" BOOLEAN   NOT NULL DEFAULT false,
    "lastTestedAt"      TIMESTAMP(3),
    "lastTestOk"        BOOLEAN,
    "lastTestError"     TEXT,
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL,

    CONSTRAINT "userapiconfig_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "userapiconfig"
    ADD CONSTRAINT "userapiconfig_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
