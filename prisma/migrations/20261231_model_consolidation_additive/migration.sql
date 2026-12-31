-- Prepared additive migration (NOT YET EXECUTED against Neon PostgreSQL)
-- Consolidates Series/Saga author & book order, Note EPUB CFI anchor, and Quote lastReadAt.
-- 100% additive, zero destructive drops, preserves all existing historical data.

ALTER TABLE "Collection" ADD COLUMN IF NOT EXISTS "author" TEXT DEFAULT '';

ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "seriesOrder" INTEGER;

ALTER TABLE "Note" ADD COLUMN IF NOT EXISTS "cfi" TEXT;

ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "lastReadAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Book_sagaId_seriesOrder_idx" ON "Book"("sagaId", "seriesOrder");
