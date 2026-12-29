-- CreateTable
CREATE TABLE "LoanRecord" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "borrowerName" TEXT NOT NULL,
    "loanDate" TEXT NOT NULL,
    "dueDate" TEXT,
    "returnedAt" TEXT,
    "status" TEXT NOT NULL DEFAULT 'on_loan',
    "notes" TEXT DEFAULT '',
    "usuario" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoanRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LoanRecord_usuario_idx" ON "LoanRecord"("usuario");

-- CreateIndex
CREATE INDEX "LoanRecord_bookId_idx" ON "LoanRecord"("bookId");

-- CreateIndex
CREATE INDEX "LoanRecord_usuario_status_idx" ON "LoanRecord"("usuario", "status");

-- AddForeignKey
ALTER TABLE "LoanRecord" ADD CONSTRAINT "LoanRecord_usuario_fkey" FOREIGN KEY ("usuario") REFERENCES "User"("usuario") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanRecord" ADD CONSTRAINT "LoanRecord_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE CASCADE ON UPDATE CASCADE;
