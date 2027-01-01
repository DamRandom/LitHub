-- LitHub: Manual Notes Personal Reflection & Photo Support (Additive Migration — DO NOT RUN WITHOUT APPROVAL)
-- 100% additive, preserves all existing notes, quotes, and historical data.

ALTER TABLE "Note"
  ADD COLUMN IF NOT EXISTS "reflection" TEXT,
  ADD COLUMN IF NOT EXISTS "imageUrl" TEXT DEFAULT '';

-- ROLLBACK PLAN (manual, if ever needed):
--   ALTER TABLE "Note" DROP COLUMN IF EXISTS "imageUrl";
--   ALTER TABLE "Note" DROP COLUMN IF EXISTS "reflection";
