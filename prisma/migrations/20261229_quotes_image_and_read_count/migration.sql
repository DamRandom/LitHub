-- Additive migration for Visual Reading Notes / Quotes Redesign V1
-- Preserves all existing Quote records without data loss.
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT DEFAULT '';
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "readCount" INTEGER NOT NULL DEFAULT 0;
