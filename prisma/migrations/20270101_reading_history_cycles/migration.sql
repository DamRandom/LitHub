-- LitHub: Reading History & Re-reading System (Additive Migration — DO NOT RUN WITHOUT APPROVAL)
-- Safe, non-destructive schema evolution + non-destructive duplicate reconciliation + idempotent backfill.

-- 0. Ultra-conservative, non-destructive reconciliation of any pre-existing duplicate (bookId, cycleNumber)
--    Preserves ALL rows (zero DELETEs) and NEVER modifies non-duplicate historical cycles.
--    Only colliding duplicate rows (dup_rank > 1, ordered by createdAt ASC, id ASC) are reassigned
--    to max_cycle_number + 1, + 2, ... for that book so the unique index can be created safely.
WITH ranked_dups AS (
  SELECT
    rc."id",
    rc."bookId",
    rc."cycleNumber",
    rc."createdAt",
    ROW_NUMBER() OVER (
      PARTITION BY rc."bookId", rc."cycleNumber"
      ORDER BY rc."createdAt" ASC, rc."id" ASC
    ) AS dup_rank,
    MAX(rc."cycleNumber") OVER (PARTITION BY rc."bookId") AS max_cycle_number
  FROM "ReadingCycle" rc
),
only_duplicates AS (
  SELECT
    "id",
    max_cycle_number + ROW_NUMBER() OVER (
      PARTITION BY "bookId"
      ORDER BY "cycleNumber" ASC, "createdAt" ASC, "id" ASC
    ) AS new_cycle_number
  FROM ranked_dups
  WHERE dup_rank > 1
)
UPDATE "ReadingCycle" rc
SET "cycleNumber" = od.new_cycle_number
FROM only_duplicates od
WHERE rc."id" = od."id";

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

-- 3. Distinguish manual notes from reader-created notes (nullable, never guesses ambiguous legacy notes)
ALTER TABLE "Note"
  ADD COLUMN IF NOT EXISTS "source" TEXT;

-- Conservative high-confidence backfill: ONLY mark legacy notes containing the exact
-- reader-generated excerpt marker as 'reader'. Ambiguous historical notes remain NULL
-- so no origin is fabricated and original behavior is preserved.
UPDATE "Note"
SET "source" = 'reader'
WHERE "source" IS NULL
  AND "content" LIKE '%— Quoted excerpt:%';

-- 4. Idempotent historical backfill for already-finished books:
--    Covers BOTH:
--      a) Finished books that have NO ReadingCycle rows yet, AND
--      b) Finished books that have older archived cycles, whose latest Book.dateFinished
--         is not yet recorded in ReadingCycle (e.g., Kingdom of Ash finished on 2026-12-31
--         after 2025 archived cycles).
--    Preserves dateStarted, dateFinished, and valid rating (1..5), without inventing reviews.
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
  COALESCE(
    (SELECT MAX(rc."cycleNumber") FROM "ReadingCycle" rc WHERE rc."bookId" = b."id"),
    0
  ) + 1,
  NULLIF(TRIM(b."dateStarted"), ''),
  NULLIF(TRIM(b."dateFinished"), ''),
  CASE WHEN b."rating" BETWEEN 1 AND 5 THEN b."rating" ELSE NULL END,
  NULL,
  COALESCE(b."createdAt", CURRENT_TIMESTAMP),
  CURRENT_TIMESTAMP
FROM "Book" b
WHERE b."status" = 'finished'
  AND b."deletedAt" IS NULL
  AND (
    NOT EXISTS (
      SELECT 1 FROM "ReadingCycle" rc WHERE rc."bookId" = b."id"
    )
    OR (
      NULLIF(TRIM(b."dateFinished"), '') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM "ReadingCycle" rc
        WHERE rc."bookId" = b."id"
          AND rc."finishedAt" = NULLIF(TRIM(b."dateFinished"), '')
      )
    )
  )
ON CONFLICT DO NOTHING;

-- 5. Idempotent initialization of active open ReadingCycle for books currently in `reading`
--    that do NOT already have an open cycle (finishedAt IS NULL), so new ReadingSessions
--    immediately associate with the active cycle without creating duplicates.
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
  'rc_active_backfill_' || b."id",
  b."id",
  b."usuario",
  COALESCE(
    (SELECT MAX(rc."cycleNumber") FROM "ReadingCycle" rc WHERE rc."bookId" = b."id"),
    0
  ) + 1,
  NULLIF(TRIM(b."dateStarted"), ''),
  NULL,
  NULL,
  NULL,
  COALESCE(b."createdAt", CURRENT_TIMESTAMP),
  CURRENT_TIMESTAMP
FROM "Book" b
WHERE b."status" = 'reading'
  AND b."deletedAt" IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "ReadingCycle" rc
    WHERE rc."bookId" = b."id"
      AND rc."finishedAt" IS NULL
  )
ON CONFLICT DO NOTHING;

-- Historical ReadingSessions intentionally remain with cycleId = NULL
-- so no speculative/inaccurate associations are fabricated.

-- ROLLBACK PLAN (manual, if ever needed):
--   DELETE FROM "ReadingCycle"
--     WHERE "id" LIKE 'rc_backfill_%'
--        OR "id" LIKE 'rc_active_backfill_%';
--   ALTER TABLE "Note" DROP COLUMN IF EXISTS "source";
--   ALTER TABLE "ReadingSession" DROP CONSTRAINT IF EXISTS "ReadingSession_cycleId_fkey";
--   DROP INDEX IF EXISTS "ReadingSession_cycleId_idx";
--   ALTER TABLE "ReadingSession" DROP COLUMN IF EXISTS "cycleId";
--   DROP INDEX IF EXISTS "ReadingCycle_bookId_cycleNumber_key";
--   ALTER TABLE "ReadingCycle" DROP COLUMN IF EXISTS "updatedAt";
--   ALTER TABLE "ReadingCycle" DROP COLUMN IF EXISTS "personalReview";
--   ALTER TABLE "ReadingCycle" DROP COLUMN IF EXISTS "rating";
