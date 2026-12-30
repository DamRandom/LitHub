-- Phase 5.1: Additive Offline-First Sync, Default Book Catalog & Preferences Schema
-- 100% additive and safe for existing Neon PostgreSQL data.

-- User: dataEpoch (for Reset Application Data) + syncSeq (monotonic per-user cursor)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "dataEpoch" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "syncSeq" INTEGER NOT NULL DEFAULT 0;

-- Collection: sync version, cursor, tombstone
ALTER TABLE "Collection" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Collection" ADD COLUMN IF NOT EXISTS "serverSeq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Collection" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Collection_usuario_serverSeq_idx" ON "Collection"("usuario", "serverSeq");

-- Book: defaultBookKey, file integrity metadata, sync version, cursor, tombstone
ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "fileSha256" TEXT;
ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "fileSizeBytes" INTEGER;
ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "defaultBookKey" TEXT;
ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "serverSeq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Book" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "Book_usuario_defaultBookKey_key" ON "Book"("usuario", "defaultBookKey");
CREATE INDEX IF NOT EXISTS "Book_usuario_serverSeq_idx" ON "Book"("usuario", "serverSeq");

-- Quote: sync version, cursor, tombstone
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "serverSeq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Quote_usuario_serverSeq_idx" ON "Quote"("usuario", "serverSeq");

-- Note: sync version, cursor, tombstone
ALTER TABLE "Note" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Note" ADD COLUMN IF NOT EXISTS "serverSeq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Note" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Note_usuario_serverSeq_idx" ON "Note"("usuario", "serverSeq");

-- ReadingSession: sync version, cursor, tombstone
ALTER TABLE "ReadingSession" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "ReadingSession" ADD COLUMN IF NOT EXISTS "serverSeq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ReadingSession" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "ReadingSession_usuario_serverSeq_idx" ON "ReadingSession"("usuario", "serverSeq");

-- LoanRecord: sync version, cursor, tombstone
ALTER TABLE "LoanRecord" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "LoanRecord" ADD COLUMN IF NOT EXISTS "serverSeq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "LoanRecord" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "LoanRecord_usuario_serverSeq_idx" ON "LoanRecord"("usuario", "serverSeq");

-- ReadingGoal: sync version, cursor, tombstone
ALTER TABLE "ReadingGoal" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "ReadingGoal" ADD COLUMN IF NOT EXISTS "serverSeq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ReadingGoal" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "ReadingGoal_usuario_serverSeq_idx" ON "ReadingGoal"("usuario", "serverSeq");

-- MonthlyPlannedBook: sync version, cursor, tombstone
ALTER TABLE "MonthlyPlannedBook" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "MonthlyPlannedBook" ADD COLUMN IF NOT EXISTS "serverSeq" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MonthlyPlannedBook" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "MonthlyPlannedBook_usuario_serverSeq_idx" ON "MonthlyPlannedBook"("usuario", "serverSeq");

-- Highlight: new model for CFI-anchored highlights
CREATE TABLE IF NOT EXISTS "Highlight" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "cfiRange" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'amber',
    "note" TEXT DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "serverSeq" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Highlight_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Highlight_usuario_idx" ON "Highlight"("usuario");
CREATE INDEX IF NOT EXISTS "Highlight_usuario_serverSeq_idx" ON "Highlight"("usuario", "serverSeq");
CREATE INDEX IF NOT EXISTS "Highlight_bookId_idx" ON "Highlight"("bookId");
ALTER TABLE "Highlight" ADD CONSTRAINT "Highlight_usuario_fkey" FOREIGN KEY ("usuario") REFERENCES "User"("usuario") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Highlight" ADD CONSTRAINT "Highlight_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- UserPreferences: portable synced reader & TTS settings
CREATE TABLE IF NOT EXISTS "UserPreferences" (
    "usuario" TEXT NOT NULL,
    "theme" TEXT NOT NULL DEFAULT 'light',
    "fontSize" INTEGER NOT NULL DEFAULT 100,
    "fontFamily" TEXT NOT NULL DEFAULT 'serif',
    "lineHeight" DOUBLE PRECISION NOT NULL DEFAULT 1.7,
    "margins" TEXT NOT NULL DEFAULT 'normal',
    "ttsRate" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "ttsAutoAdvance" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "serverSeq" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPreferences_pkey" PRIMARY KEY ("usuario")
);
ALTER TABLE "UserPreferences" ADD CONSTRAINT "UserPreferences_usuario_fkey" FOREIGN KEY ("usuario") REFERENCES "User"("usuario") ON DELETE CASCADE ON UPDATE CASCADE;

-- IdempotencyRecord: guarantees at-most-once mutation execution for offline sync
CREATE TABLE IF NOT EXISTS "IdempotencyRecord" (
    "id" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "responseJson" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "IdempotencyRecord_usuario_idempotencyKey_key" ON "IdempotencyRecord"("usuario", "idempotencyKey");
CREATE INDEX IF NOT EXISTS "IdempotencyRecord_createdAt_idx" ON "IdempotencyRecord"("createdAt");
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_usuario_fkey" FOREIGN KEY ("usuario") REFERENCES "User"("usuario") ON DELETE CASCADE ON UPDATE CASCADE;
