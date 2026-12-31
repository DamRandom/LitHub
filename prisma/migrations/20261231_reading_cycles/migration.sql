-- Additive migration: preserve historical reading cycles for re-reads without altering existing books
CREATE TABLE IF NOT EXISTS "ReadingCycle" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "cycleNumber" INTEGER NOT NULL DEFAULT 1,
    "startedAt" TEXT,
    "finishedAt" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReadingCycle_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ReadingCycle_usuario_idx" ON "ReadingCycle"("usuario");
CREATE INDEX IF NOT EXISTS "ReadingCycle_bookId_idx" ON "ReadingCycle"("bookId");
CREATE INDEX IF NOT EXISTS "ReadingCycle_usuario_finishedAt_idx" ON "ReadingCycle"("usuario", "finishedAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ReadingCycle_usuario_fkey'
    ) THEN
        ALTER TABLE "ReadingCycle"
            ADD CONSTRAINT "ReadingCycle_usuario_fkey"
            FOREIGN KEY ("usuario") REFERENCES "User"("usuario")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ReadingCycle_bookId_fkey'
    ) THEN
        ALTER TABLE "ReadingCycle"
            ADD CONSTRAINT "ReadingCycle_bookId_fkey"
            FOREIGN KEY ("bookId") REFERENCES "Book"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
