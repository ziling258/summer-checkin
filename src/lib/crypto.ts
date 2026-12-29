import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// ============================================================
// 对称加密：给「用户自带 API Key」用
//
// 密钥不单独存一份环境变量，而是从已有的 BETTER_AUTH_SECRET 派生。
// 理由：多一个必须配置的环境变量，就多一个「部署时忘了配、密钥等于明文」
// 的失败模式；而 BETTER_AUTH_SECRET 本来就是这个应用唯一的根密钥，
// 它丢失时用户的登录态也全部失效，两者生命周期天然一致。
//
// 代价要说清楚：轮换 BETTER_AUTH_SECRET 会让所有已保存的 Key 解不开
// （此时 decrypt 会抛错，调用方应提示用户重新填写，而不是静默失败）。
//
// 注意这是「服务端」模块：只在 Route Handler / Server Action 里 import，
// 绝不能出现在客户端组件里，否则构建期就会把 node:crypto 打进浏览器包。
// ============================================================

/** 密文前缀，用于将来算法升级时区分新旧格式 */
const VERSION = "v1";
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12; // GCM 推荐 12 字节

/**
 * 从根密钥派生 32 字节 AES 密钥。
 *
 * 用 sha256 而不是直接截取前 32 字节：BETTER_AUTH_SECRET 长度不定
 * （可能只有 16 字符），截取会让熵不足；hash 之后无论输入多短，
 * 输出的 32 字节分布都是均匀的。没有加盐是刻意的——这是确定性派生，
 * 每次启动都要能算出同一把密钥来解开旧密文。
 */
function deriveKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) {
    throw new Error(
      "[crypto] 缺少 BETTER_AUTH_SECRET，无法加解密用户 API Key。请在 .env 中配置一个足够长的随机串。"
    );
  }
  return createHash("sha256").update(secret).digest();
}

/**
 * 加密一段明文，返回 `v1:iv:tag:ciphertext`（四段都是 base64）。
 *
 * GCM 自带完整性校验：任何一段被篡改，解密时会直接抛错，
 * 不会像 CBC 那样悄悄解出错误内容。
 */
export function encryptSecret(plain: string): string {
  const key = deriveKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ciphertext.toString("base64")].join(":");
}

/**
 * 解密 `encryptSecret` 的产物。
 *
 * 格式不对 / 密钥换过 / 密文被改过，统一抛错。调用方要把它当成
 * 「这条配置不可用」，提示用户重新填写，而不是回退到某个默认密钥。
 */
export function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error("[crypto] 密文格式不受支持");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveKey();
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return plain.toString("utf8");
}

/**
 * 从明文 Key 生成用于界面回显的提示串，例如 `sk-1234****abcd`。
 *
 * 规则保守：长度不足 12 的当作异常输入，只回显末四位，
 * 避免把过短的 key 大段暴露出去。
 */
export function maskKey(plain: string): string {
  const trimmed = plain.trim();
  if (trimmed.length <= 8) return "****";
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}
