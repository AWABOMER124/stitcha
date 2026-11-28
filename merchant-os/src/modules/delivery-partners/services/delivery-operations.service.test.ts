import { beforeEach, describe, expect, it, vi } from "vitest";
import { BusinessRuleError } from "@/lib/errors";

const txMock = {
  $queryRaw: vi.fn().mockResolvedValue([]),
  deliveryPartner: { findUniqueOrThrow: vi.fn() },
  merchantDeliveryPartner: { findUnique: vi.fn() },
  outboxJob: { upsert: vi.fn().mockResolvedValue({}) },
  deliveryQuote: { findFirst: vi.fn(), updateMany: vi.fn() },
  order: { update: vi.fn() },
  platformShipment: { create: vi.fn() },
  codCollection: { create: vi.fn() },
};

const prismaMock = {
  order: { findUnique: vi.fn() },
  branch: { findFirst: vi.fn() },
  deliveryPartnerPricingRule: { findMany: vi.fn() },
  deliveryQuote: { updateMany: vi.fn(), create: vi.fn() },
  $transaction: vi.fn(),
};

vi.mock("@/lib/db/prisma", () => ({ default: prismaMock }));
vi.mock("./partner-integration.service", () => ({
  dispatchShipmentToPartner: vi.fn().mockResolvedValue(null),
}));

const { quotePlatformDelivery, acceptDeliveryQuote } =
  await import("./delivery-operations.service");

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation(async (value: unknown) => {
    if (typeof value === "function")
      return (value as (tx: typeof txMock) => unknown)(txMock);
    return Promise.all(value as Promise<unknown>[]);
  });
  txMock.deliveryQuote.updateMany.mockResolvedValue({ count: 1 });
  txMock.order.update.mockResolvedValue({});
  txMock.platformShipment.create.mockResolvedValue({
    id: "shipment_1",
    trackingCode: "WSL-1",
  });
  txMock.codCollection.create.mockResolvedValue({});
  txMock.deliveryPartner.findUniqueOrThrow.mockResolvedValue({ id: 'partner_1', isActive: true, status: 'ACTIVE', appStatus: 'PUBLISHED', supportsCod: true, providerConfig: { isActive: true, providerKey: 'TEST_SIMULATOR' } });
  txMock.merchantDeliveryPartner.findUnique.mockResolvedValue({ isActive: true });
});

describe("quotePlatformDelivery", () => {
  it('offers all eligible installed companies instead of limiting the picker to three', async () => {
    prismaMock.order.findUnique.mockResolvedValue({ merchantId: 'merchant_1', deliveryMethod: 'MERCHANT_DELIVERY', status: 'NEW', platformShipment: null,
      branch: { lat: null, lng: null }, delivery: { city: 'الخرطوم', area: 'الكلاكلة القبة', address: 'محطة 9', lat: null, lng: null } });
    prismaMock.deliveryPartnerPricingRule.findMany.mockResolvedValue(Array.from({ length: 5 }, (_, i) => ({
      id: `rule-${i}`, partnerId: `partner-${i}`, baseFee: 500 + i, perKmFee: 0, minimumFee: 0, maxDistanceKm: null, currency: 'SDG',
      partner: { id: `partner-${i}`, providerConfig: { integrationMode: 'APP_V1' } }, serviceArea: { isActive: true, partnerId: `partner-${i}`, city: 'الخرطوم', district: 'الكلاكلة القبة' },
    })));
    prismaMock.deliveryQuote.create.mockImplementation(async ({ data }: { data: unknown }) => data);
    expect(await quotePlatformDelivery('order_1')).toHaveLength(5);
  });
  it('quotes a matching district at its fixed fee when pickup and dropoff coordinates are absent', async () => {
    prismaMock.order.findUnique.mockResolvedValue({ merchantId: 'merchant_1', deliveryMethod: 'MERCHANT_DELIVERY', status: 'NEW', platformShipment: null,
      branch: { lat: null, lng: null }, delivery: { city: 'الخرطوم', area: 'الكلاكلة القبة', address: 'محطة 9', lat: null, lng: null } });
    const fixed = { id: 'fixed', partnerId: 'partner_1', baseFee: 500, perKmFee: 0, minimumFee: 0, maxDistanceKm: null, currency: 'SDG',
      partner: { id: 'partner_1', providerConfig: { integrationMode: 'APP_V1' } },
      serviceArea: { isActive: true, partnerId: 'partner_1', city: 'الخرطوم', district: 'الكلاكلة القبة' } };
    prismaMock.deliveryPartnerPricingRule.findMany.mockResolvedValue([fixed, { ...fixed, id: 'distance', perKmFee: 50 },
      { ...fixed, id: 'wrong-district', serviceArea: { ...fixed.serviceArea, district: 'حي آخر' } }]);
    prismaMock.deliveryQuote.create.mockImplementation(async ({ data }: { data: unknown }) => data);
    const result = await quotePlatformDelivery('order_1');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ pricingRuleId: 'fixed', fee: 500, distanceKm: null });
  });
  it("rejects pickup and completed orders before quoting", async () => {
    prismaMock.order.findUnique.mockResolvedValue({
      deliveryMethod: "PICKUP",
      status: "NEW",
      delivery: null,
      branch: null,
      platformShipment: null,
    });
    await expect(quotePlatformDelivery("order_1")).rejects.toThrow(
      BusinessRuleError,
    );

    prismaMock.order.findUnique.mockResolvedValue({
      deliveryMethod: "MERCHANT_DELIVERY",
      status: "DELIVERED",
      delivery: null,
      branch: null,
      platformShipment: null,
    });
    await expect(quotePlatformDelivery("order_1")).rejects.toThrow(
      "can no longer request delivery",
    );
  });

  it("returns one cheapest quote per partner when pricing rules overlap", async () => {
    prismaMock.order.findUnique.mockResolvedValue({
      merchantId: "merchant_1",
      deliveryMethod: "MERCHANT_DELIVERY",
      status: "NEW",
      platformShipment: null,
      branch: { lat: 15.5, lng: 32.5 },
      delivery: { city: "بورتسودان", area: "ديم عرب", address: "عنوان اختبار", lat: 15.51, lng: 32.51 },
    });
    prismaMock.deliveryPartnerPricingRule.findMany.mockResolvedValue([
      {
        id: "rule_expensive",
        partnerId: "partner_1",
        baseFee: 1000,
        perKmFee: 0,
        minimumFee: 0,
        maximumFee: null,
        maxDistanceKm: null,
        currency: "SDG",
        partner: { id: "partner_1" },
        serviceArea: { isActive: true, partnerId: 'partner_1', centerLat: 15.5, centerLng: 32.5, radiusKm: 20 },
      },
      {
        id: "rule_cheap",
        partnerId: "partner_1",
        baseFee: 500,
        perKmFee: 0,
        minimumFee: 0,
        maximumFee: null,
        maxDistanceKm: null,
        currency: "SDG",
        partner: { id: "partner_1" },
        serviceArea: { isActive: true, partnerId: 'partner_1', centerLat: 15.5, centerLng: 32.5, radiusKm: 20 },
      },
      {
        id: "rule_other",
        partnerId: "partner_2",
        baseFee: 700,
        perKmFee: 0,
        minimumFee: 0,
        maximumFee: null,
        maxDistanceKm: null,
        currency: "SDG",
        partner: { id: "partner_2" },
        serviceArea: { isActive: true, partnerId: 'partner_2', centerLat: 15.5, centerLng: 32.5, radiusKm: 20 },
      },
    ]);
    prismaMock.deliveryQuote.create.mockImplementation(
      async ({
        data,
      }: {
        data: { partnerId: string; fee: number; pricingRuleId: string };
      }) => data,
    );

    const quotes = (await quotePlatformDelivery(
      "order_1",
    )) as unknown as Array<{
      partnerId: string;
      fee: number;
      pricingRuleId: string;
    }>;

    expect(quotes).toHaveLength(2);
    expect(quotes).toContainEqual(
      expect.objectContaining({
        partnerId: "partner_1",
        fee: 500,
        pricingRuleId: "rule_cheap",
      }),
    );
  });
});

describe("acceptDeliveryQuote", () => {
  function addressQuote() {
    return { id: 'quote_1', orderId: 'order_1', status: 'OFFERED', expiresAt: new Date(Date.now() + 60000), fee: 25, currency: 'SDG',
      partnerId: 'partner_1', partner: { supportsCod: true }, distanceKm: null,
      pricingRule: { isActive: true, partnerId: 'partner_1', baseFee: 25, perKmFee: 0, minimumFee: 0, currency: 'SDG',
        serviceArea: { isActive: true, partnerId: 'partner_1', city: 'الخرطوم', district: 'الكلاكلة القبة' } },
      order: { merchantId: 'merchant_1', status: 'READY', deliveryMethod: 'MERCHANT_DELIVERY', branch: { lat: null, lng: null },
        delivery: { city: 'الخرطوم', area: 'الكلاكلة القبة', address: 'محطة 9', lat: null, lng: null },
        subtotal: 100, discount: 10, tax: 5, total: 95, paymentMethod: 'CASH', payment: { id: 'payment_1' }, platformShipment: null } };
  }
  it('accepts a fixed district quote with no coordinates', async () => {
    txMock.deliveryQuote.findFirst.mockResolvedValue(addressQuote());
    await acceptDeliveryQuote('order_1', 'quote_1');
    expect(txMock.platformShipment.create).toHaveBeenCalledOnce();
    expect(txMock.codCollection.create).toHaveBeenCalledWith({ data: { shipmentId: 'shipment_1', expectedAmount: 120, currency: 'SDG' } });
  });
  it('rechecks district coverage before accepting a quote without coordinates', async () => {
    const quote = addressQuote(); quote.order.delivery.area = 'حي آخر';
    txMock.deliveryQuote.findFirst.mockResolvedValue(quote);
    await expect(acceptDeliveryQuote('order_1', 'quote_1')).rejects.toThrow('coverage changed');
    expect(txMock.platformShipment.create).not.toHaveBeenCalled();
  });
  it('rejects a changed price before accepting the old quote', async () => {
    const quote = addressQuote(); quote.pricingRule.baseFee = 50;
    txMock.deliveryQuote.findFirst.mockResolvedValue(quote);
    await expect(acceptDeliveryQuote('order_1', 'quote_1')).rejects.toThrow('price or coverage changed');
    expect(txMock.order.update).not.toHaveBeenCalled();
  });
  it("updates order and payment totals and creates COD custody for the exact final total", async () => {
    txMock.deliveryQuote.findFirst.mockResolvedValue({
      id: "quote_1",
      orderId: "order_1",
      status: "OFFERED",
      expiresAt: new Date(Date.now() + 60_000),
      fee: 25,
      currency: "SDG",
      partnerId: "partner_1",
      partner: { supportsCod: true },
      distanceKm: 0,
      pricingRule: { baseFee: 25, perKmFee: 0, minimumFee: 0, currency: "SDG", isActive: true, partnerId: 'partner_1', serviceArea: { isActive: true, partnerId: 'partner_1', centerLat: 15.5, centerLng: 32.5, radiusKm: 20 } },
      order: {
        merchantId: 'merchant_1', status: 'READY', deliveryMethod: 'MERCHANT_DELIVERY',
        branch: { lat: 15.5, lng: 32.5 }, delivery: { city: "بورتسودان", area: "ديم عرب", address: "عنوان اختبار", lat: 15.5, lng: 32.5 },
        subtotal: 100,
        discount: 10,
        tax: 5,
        total: 90,
        paymentMethod: "CASH",
        payment: { id: "payment_1" },
        platformShipment: null,
      },
    });

    await acceptDeliveryQuote("order_1", "quote_1");

    expect(txMock.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "order_1" },
        data: expect.objectContaining({
          deliveryFee: 25,
          total: 120,
          payment: { update: { amount: 120 } },
        }),
      }),
    );
    expect(txMock.codCollection.create).toHaveBeenCalledWith({
      data: { shipmentId: "shipment_1", expectedAmount: 120, currency: "SDG" },
    });
  });

  it("rejects duplicate shipment creation", async () => {
    txMock.deliveryQuote.findFirst.mockResolvedValue({
      id: "quote_1",
      orderId: "order_1",
      status: "OFFERED",
      expiresAt: new Date(Date.now() + 60_000),
      fee: 25,
      currency: "SDG",
      partnerId: "partner_1",
      partner: { supportsCod: true },
      order: {
        paymentMethod: "CASH",
        payment: null,
        platformShipment: { id: "existing" },
      },
    });
    await expect(acceptDeliveryQuote("order_1", "quote_1")).rejects.toThrow(
      "already exists",
    );
  });
});
