-- Phase A: Authentication & Database Hardening
-- 100% additive on User + AuthRateLimit table. Preserves all users, password hashes, and relations.
-- Normalizes existing roles ('usuario' / 'user') to 'user'. Does NOT promote any account to 'admin'.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);
ALTER TABLE "User" ALTER COLUMN "rol" SET DEFAULT 'user';

UPDATE "User"
SET "rol" = 'user'
WHERE "rol" IS NULL
   OR TRIM("rol") = ''
   OR LOWER(TRIM("rol")) IN ('usuario', 'user');

CREATE TABLE IF NOT EXISTS "AuthRateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthRateLimit_pkey" PRIMARY KEY ("key")
);

CREATE INDEX IF NOT EXISTS "AuthRateLimit_expiresAt_idx" ON "AuthRateLimit"("expiresAt");
