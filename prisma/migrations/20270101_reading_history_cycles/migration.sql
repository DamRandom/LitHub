-- LitHub: Reading History & Re-reading System (Additive Migration — DO NOT RUN WITHOUT APPROVAL)
-- Safe, non-destructive schema evolution + idempotent historical backfill.

-- 1. Enrich ReadingCycle with rating, personalReview, updatedAt, and unique (bookId, cycleNumber)
ALTER TABLE "ReadingCycle"
  ADD COLUMN IF NOT EXISTS "rating" INTEGER,
  ADD COLUMN IF NOT EXISTS "personalReview" TEXT,
  ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX IF NOT EXISTS "ReadingCycle_bookId_cycleNumber_key"
  ON "ReadingCycle" ("bookId", "cycleNumber");

-- 2. Associate ReadingSession with ReadingCycle (optional FK, preserves historical sessions)
ALTER TABLE "ReadingSession"
  ADD COLUMN IF NOT EXISTS "cycleId" TEXT;

CREATE INDEX IF NOT EXISTS "ReadingSession_cycleId_idx"
  ON "ReadingSession" ("cycleId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ReadingSession_cycleId_fkey'
  ) THEN
    ALTER TABLE "ReadingSession"
      ADD CONSTRAINT "ReadingSession_cycleId_fkey"
      FOREIGN KEY ("cycleId") REFERENCES "ReadingCycle"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. Distinguish manual notes from reader-created notes (additive, preserves existing notes)
ALTER TABLE "Note"
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'manual';

-- 4. Idempotent historical backfill:
--    For already-finished books that have NO ReadingCycle yet, create ReadingCycle #1
--    preserving dateStarted, dateFinished, and valid rating (1..5), without inventing reviews.
INSERT INTO "ReadingCycle" (
  "id",
  "bookId",
  "usuario",
  "cycleNumber",
  "startedAt",
  "finishedAt",
  "rating",
  "personalReview",
  "createdAt",
  "updatedAt"
)
SELECT
  'rc_backfill_' || b."id",
  b."id",
  b."usuario",
  1,
  b."dateStarted",
  b."dateFinished",
  CASE WHEN b."rating" BETWEEN 1 AND 5 THEN b."rating" ELSE NULL END,
  NULL,
  COALESCE(b."createdAt", CURRENT_TIMESTAMP),
  CURRENT_TIMESTAMP
FROM "Book" b
WHERE b."status" = 'finished'
  AND b."deletedAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "ReadingCycle" rc WHERE rc."bookId" = b."id"
  );

-- ROLLBACK PLAN (manual, if ever needed):
--   DELETE FROM "ReadingCycle" WHERE "id" LIKE 'rc_backfill_%';
--   ALTER TABLE "Note" DROP COLUMN IF EXISTS "source";
--   ALTER TABLE "ReadingSession" DROP CONSTRAINT IF EXISTS "ReadingSession_cycleId_fkey";
--   DROP INDEX IF EXISTS "ReadingSession_cycleId_idx";
--   ALTER TABLE "ReadingSession" DROP COLUMN IF EXISTS "cycleId";
--   DROP INDEX IF EXISTS "ReadingCycle_bookId_cycleNumber_key";
--   ALTER TABLE "ReadingCycle" DROP COLUMN IF EXISTS "updatedAt";
--   ALTER TABLE "ReadingCycle" DROP COLUMN IF EXISTS "personalReview";
--   ALTER TABLE "ReadingCycle" DROP COLUMN IF EXISTS "rating";
