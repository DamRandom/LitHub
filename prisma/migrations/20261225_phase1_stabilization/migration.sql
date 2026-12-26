-- Phase 1: Safe additive migration (non-destructive, preserves all existing records)

-- 1. User: server-side JWT session revocation counter
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- 2. Book: cross-device EPUB location + collection FK index
ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "lastCfi" TEXT;
CREATE INDEX IF NOT EXISTS "Book_sagaId_idx" ON "Book"("sagaId");

-- 3. Collection: owner lookup index
CREATE INDEX IF NOT EXISTS "Collection_usuario_idx" ON "Collection"("usuario");

-- 4. Note: updatedAt timestamp for real note edits
ALTER TABLE "Note" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- 5. ReadingSession: exact seconds + start/end timestamps + date index
ALTER TABLE "ReadingSession" ADD COLUMN IF NOT EXISTS "durationSeconds" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ReadingSession" ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMP(3);
ALTER TABLE "ReadingSession" ADD COLUMN IF NOT EXISTS "endedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "ReadingSession_usuario_date_idx" ON "ReadingSession"("usuario", "date");
