-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "paymentReference" TEXT,
ADD COLUMN     "stockReleasedAt" TIMESTAMP(3);

-- Orders cancelled before this release never held stock
UPDATE "orders" SET "stockReleasedAt" = CURRENT_TIMESTAMP WHERE "status" = 'CANCELLED';

-- CreateTable
CREATE TABLE "payment_issues" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_issues_reference_key" ON "payment_issues"("reference");

-- CreateIndex
CREATE INDEX "payment_issues_orderId_idx" ON "payment_issues"("orderId");

-- CreateIndex
CREATE INDEX "orders_userId_createdAt_idx" ON "orders"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "orders_status_createdAt_idx" ON "orders"("status", "createdAt");

-- CreateIndex
CREATE INDEX "order_items_orderId_idx" ON "order_items"("orderId");
