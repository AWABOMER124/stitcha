ALTER TABLE "orders" ADD COLUMN "paymentLinkToken" TEXT;
CREATE UNIQUE INDEX "orders_paymentLinkToken_key" ON "orders"("paymentLinkToken");
CREATE OR REPLACE FUNCTION lock_assisted_sale_amount() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW."subtotal", NEW."deliveryFee", NEW."discount", NEW."tax", NEW."total")
     IS DISTINCT FROM ROW(OLD."subtotal", OLD."deliveryFee", OLD."discount", OLD."tax", OLD."total") THEN
    IF EXISTS (SELECT 1 FROM "sales_quotes" WHERE "orderId" = OLD."id") THEN
      RAISE EXCEPTION 'ASSISTED_SALE_AMOUNT_LOCKED: negotiated order total cannot change';
    END IF;
    IF OLD."paymentLinkToken" IS NOT NULL THEN
      RAISE EXCEPTION 'ORDER_PAYMENT_AMOUNT_LOCKED: shared payment total cannot change';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
