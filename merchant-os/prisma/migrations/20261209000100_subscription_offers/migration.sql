CREATE TABLE "merchant_subscription_offers" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "merchantId" TEXT NOT NULL REFERENCES "merchants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "planId" TEXT NOT NULL REFERENCES "merchant_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "amount" DECIMAL(10,2) NOT NULL CHECK ("amount" > 0),
  "currency" TEXT NOT NULL CHECK ("currency" IN ('SAR','USD')),
  "billingInterval" "SubscriptionBillingInterval" NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "redeemedAt" TIMESTAMP(3),
  "redeemedRequestId" TEXT,
  "revokedAt" TIMESTAMP(3),
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "merchant_subscription_offers_tokenHash_key" ON "merchant_subscription_offers"("tokenHash");
CREATE INDEX "merchant_subscription_offers_merchantId_createdAt_idx" ON "merchant_subscription_offers"("merchantId","createdAt");
ALTER TABLE "merchant_plan_change_requests" ADD COLUMN "offerId" TEXT;
ALTER TABLE "merchant_plan_change_requests" ADD CONSTRAINT "merchant_plan_change_requests_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "merchant_subscription_offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "merchant_plan_change_requests_offerId_idx" ON "merchant_plan_change_requests"("offerId");
