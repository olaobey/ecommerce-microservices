-- AlterTable
ALTER TABLE "payment_issues" ADD COLUMN     "resolvedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "payment_issues_resolvedAt_createdAt_idx" ON "payment_issues"("resolvedAt", "createdAt");
