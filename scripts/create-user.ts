/* ============================================================
 * 管理员创建账号（自助注册默认关闭后的唯一开号入口）
 * 用法:  npx tsx scripts/create-user.ts <邮箱> <密码> [昵称]
 * 示例:  npx tsx scripts/create-user.ts alice@example.com Passw0rd!  Alice
 *
 * 容器内跑（服务器）:
 *   docker exec summer-checkin-app node node_modules/tsx/dist/cli.mjs \
 *     /app/scripts/create-user.ts alice@example.com Passw0rd! Alice
 *
 * 密码哈希直接调用 better-auth/crypto 的 hashPassword，
 * 与登录校验同一套实现，升级 better-auth 后不会失配。
 * ============================================================ */
import { config as loadEnv } from "dotenv";
loadEnv({ path: ".env" });
loadEnv({ path: ".env.local", override: true });

import { hashPassword } from "better-auth/crypto";
import { PrismaClient } from "../src/lib/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const email = process.argv[2]?.trim().toLowerCase();
const password = process.argv[3];
const name = process.argv[4]?.trim() || email?.split("@")[0] || "成员";

if (!email || !password) {
  console.error("用法: tsx scripts/create-user.ts <邮箱> <密码> [昵称]");
  process.exit(1);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("❌ 邮箱格式不正确");
  process.exit(1);
}
if (password.length < 8) {
  console.error("❌ 密码至少需要 8 位");
  process.exit(1);
}

async function main() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
  const prisma = new PrismaClient({ adapter });

  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) {
    console.error(`❌ 该邮箱已存在: ${email}（改密码请用 scripts/reset-password.ts）`);
    await prisma.$disconnect();
    process.exit(1);
  }

  const hash = await hashPassword(password);

  // 邮箱由管理员线下确认，直接标记已验证，避免卡在未验证状态
  const user = await prisma.user.create({
    data: { name, email, emailVerified: true },
  });

  await prisma.account.create({
    data: {
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: hash,
    },
  });

  console.log(`✅ 已创建账号 ${email}（昵称 ${name}）`);

  // 与注册钩子一致：克隆引导模板（失败不影响账号可用）
  try {
    const { cloneGuideTemplates } = await import("../src/lib/onboard");
    await cloneGuideTemplates(user.id);
    console.log("✅ 已克隆引导模板（通关计划 + 引导文档）");
  } catch (e) {
    console.warn("⚠️  引导模板克隆失败（账号本身可用）:", (e as Error).message);
  }

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("失败:", e.message);
  process.exit(1);
});
