-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('TOP_UP', 'ORDER_PAYMENT');

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "email" TEXT,
ADD COLUMN     "orderId" TEXT,
ADD COLUMN     "purpose" "PaymentPurpose";

-- Copy the values that used to live in the metadata
UPDATE "transactions" SET
  "purpose" = CASE WHEN "metadata"->>'purpose' IN ('TOP_UP', 'ORDER_PAYMENT') THEN ("metadata"->>'purpose')::"PaymentPurpose" END,
  "orderId" = "metadata"->>'orderId',
  "email" = "metadata"->>'email';

-- A wallet balance can never go below zero, whatever the application does.
-- NOT VALID: applies to new writes without failing on existing rows.
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_balance_non_negative" CHECK ("balance" >= 0) NOT VALID;

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "outbox_events_publishedAt_createdAt_idx" ON "outbox_events"("publishedAt", "createdAt");

-- CreateIndex
CREATE INDEX "transactions_orderId_idx" ON "transactions"("orderId");
