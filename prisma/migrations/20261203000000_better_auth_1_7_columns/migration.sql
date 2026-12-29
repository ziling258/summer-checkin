-- better-auth 1.7 要求 account 上多四列，并新增 verification 表。
-- init 迁移（20260924020202_init）是 1.6 时代的 schema，里面没有这些对象；
-- 老库直接 `prisma migrate deploy` 会因为缺少列/表在启动时报 schema mismatch，
-- 所以这里补一份增量迁移，而不是改 init（改 init 对已部署的库不生效）。

-- AlterTable
ALTER TABLE "account" ADD COLUMN "idToken" TEXT;
ALTER TABLE "account" ADD COLUMN "accessTokenExpiresAt" TIMESTAMP(3);
ALTER TABLE "account" ADD COLUMN "refreshTokenExpiresAt" TIMESTAMP(3);
ALTER TABLE "account" ADD COLUMN "scope" TEXT;

-- CreateTable
CREATE TABLE "verification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_pkey" PRIMARY KEY ("id")
);
