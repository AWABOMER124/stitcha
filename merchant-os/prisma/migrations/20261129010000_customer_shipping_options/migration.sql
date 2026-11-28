-- Customer prices are independent of carrier charges. Existing orders,
-- references and provider mappings are retained verbatim.
ALTER TABLE "merchant_delivery_partners" ADD COLUMN "customerRates" JSONB;
ALTER TABLE "orders" ADD COLUMN "requestedShippingPartnerId" TEXT;
ALTER TABLE "deliveries" ADD COLUMN "shortAddress" TEXT;
