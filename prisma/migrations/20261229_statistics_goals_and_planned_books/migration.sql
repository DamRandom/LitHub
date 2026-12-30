-- Additive migration for LitHub Statistics System V1
-- Adds ReadingGoal (daily/monthly goals) and MonthlyPlannedBook (month-level reading plans).
-- Zero changes to existing tables or historical data.

CREATE TABLE IF NOT EXISTS "ReadingGoal" (
    "id" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL DEFAULT 'default',
    "targetPages" INTEGER,
    "targetBooks" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReadingGoal_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MonthlyPlannedBook" (
    "id" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "monthKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonthlyPlannedBook_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ReadingGoal_usuario_scope_periodKey_key" ON "ReadingGoal"("usuario", "scope", "periodKey");
CREATE INDEX IF NOT EXISTS "ReadingGoal_usuario_scope_idx" ON "ReadingGoal"("usuario", "scope");

CREATE UNIQUE INDEX IF NOT EXISTS "MonthlyPlannedBook_usuario_bookId_monthKey_key" ON "MonthlyPlannedBook"("usuario", "bookId", "monthKey");
CREATE INDEX IF NOT EXISTS "MonthlyPlannedBook_usuario_monthKey_idx" ON "MonthlyPlannedBook"("usuario", "monthKey");

DO $$ BEGIN
    ALTER TABLE "ReadingGoal" ADD CONSTRAINT "ReadingGoal_usuario_fkey" FOREIGN KEY ("usuario") REFERENCES "User"("usuario") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "MonthlyPlannedBook" ADD CONSTRAINT "MonthlyPlannedBook_usuario_fkey" FOREIGN KEY ("usuario") REFERENCES "User"("usuario") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "MonthlyPlannedBook" ADD CONSTRAINT "MonthlyPlannedBook_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
