import { beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/db/prisma';
import { encryptSecret } from '@/lib/crypto/secret';
import { saveCustomerRates } from './customer-delivery-pricing.service';
import { placeOrder } from '@/modules/storefront/services/storefront.service';
import { placeOrderSchema } from '@/modules/storefront/schemas/storefront.schemas';
import { quotePlatformDelivery, acceptDeliveryQuote } from './delivery-operations.service';
import { applyShipmentState } from './shipment-state.service';
import { editOrder } from '@/modules/orders/services/orders.service';
import { editOrderSchema } from '@/modules/orders/schemas/orders.schemas';

if (!process.env.DATABASE_URL?.includes('/wasla_comms_test')) throw new Error('Customer shipping acceptance requires the isolated database');
const suffix = randomUUID().slice(0, 8);
let merchantId: string, slug: string, partnerId: string, productId: string;
const rates = [
  { id: 'all', name: 'جميع المدن', scope: 'ALL', fee: 25 },
  { id: 'region', name: 'منطقة الرياض', scope: 'REGION', state: 'الرياض', fee: 12 },
  { id: 'free', name: 'توصيل مجاني', scope: 'CITIES', state: 'الرياض', cities: ['الرياض', 'الخرج'], fee: 0 },
];
beforeAll(async () => {
  process.env.SECRETS_ENCRYPTION_KEY = 'synthetic-customer-shipping-encryption';
  const merchant = await prisma.merchant.create({ data: { name: 'Synthetic customer shipping', slug: `customer-shipping-${suffix}`, businessType: 'RETAIL', status: 'ACTIVE', subscriptionMarket: 'SA', currency: 'SAR', phone: '+966500000000', address: 'عنوان متجر الاختبار', branches: { create: { name: 'الفرع الرئيسي', isMain: true, phone: '+966500000000', address: 'عنوان فرع الاختبار' } } } });
  merchantId = merchant.id; slug = merchant.slug;
  const category = await prisma.category.create({ data: { merchantId, name: 'اختبار', slug: `customer-shipping-${suffix}` } });
  productId = (await prisma.product.create({ data: { merchantId, categoryId: category.id, name: 'صنف تجريبي', slug: `customer-shipping-${suffix}`, price: 100 } })).id;
  partnerId = (await prisma.deliveryPartner.create({ data: { name: 'شركة اختبار التسعيرات', slug: `customer-shipping-${suffix}`, status: 'ACTIVE', appStatus: 'PUBLISHED', supportsCod: true,
    providerConfig: { create: { providerKey: 'PARTNER_HTTP_V1', market: 'SA', integrationMode: 'APP_V1', isActive: true, clientId: `customer-shipping-${suffix}`, clientSecretHash: 'synthetic-only', outboundWebhookUrl: 'https://customer-shipping.example/api/method/qiad_logistics.wassla_webhooks.receive', approvedOrigin: 'https://customer-shipping.example', webhookSigningSecret: encryptSecret('synthetic-shipping-signature') } },
    merchantConnections: { create: { merchantId, isActive: true, providerSyncStatus: 'READY', scopes: ['shipping.read_write'] } },
  } })).id;
  for (const state of ['الرياض', 'مكة المكرمة']) {
    const area = await prisma.deliveryPartnerServiceArea.create({ data: { partnerId, name: state, code: `${state}-${suffix}`, state, allCities: true, allDistricts: true } });
    await prisma.deliveryPartnerPricingRule.create({ data: { partnerId, serviceAreaId: area.id, baseFee: 20, currency: 'SAR' } });
  }
  await saveCustomerRates(merchantId, partnerId, rates);
});
function input(city: string, fee: number, state = 'الرياض') {
  return placeOrderSchema.parse({ customerName: 'مستلم تجريبي', customerPhone: '+966500000000', customerState: state, customerCity: city, customerDistrict: 'حي الاختبار', customerAddress: 'شارع اختبار، مبنى 7', customerShortAddress: 'RYSA1654', deliveryAddressVersion: '3', deliveryLat: 24.7136, deliveryLng: 46.6753, deliveryMethod: 'MERCHANT_DELIVERY', paymentMethod: 'CASH', deliveryPartnerId: partnerId, expectedDeliveryFee: fee, items: [{ productId, quantity: 1 }] });
}
describe('customer price to order to carrier to delivery status', () => {
  it('persists the agreed regional and all-city customer price in the order and payment', async () => {
    for (const [city, state, fee] of [['الدوادمي', 'الرياض', 12], ['جدة', 'مكة المكرمة', 25]] as const) {
      const result = await placeOrder(slug, input(city, fee, state));
      const order = await prisma.order.findUniqueOrThrow({ where: { id: result.orderId }, include: { payment: true } });
      expect(order.orderNumber).toMatch(/^1\d{19}$/); expect(order.requestedShippingPartnerId).toBe(partnerId);
      expect(Number(order.deliveryFee)).toBe(fee); expect(Number(order.total)).toBe(100 + fee); expect(Number(order.payment?.amount)).toBe(100 + fee);
    }
  });
  it('rejects stale prices, cross-store rate editing and overlapping city rules', async () => {
    const before = await prisma.order.count({ where: { merchantId } });
    await expect(placeOrder(slug, input('الدوادمي', 0))).rejects.toThrow('تغير سعر');
    await expect(placeOrder(slug, { ...input('الدوادمي', 12), expectedTotal: 100 })).rejects.toThrow('تغير إجمالي');
    expect(await prisma.order.count({ where: { merchantId } })).toBe(before);
    await expect(saveCustomerRates('another-store', partnerId, rates)).rejects.toThrow('فعّل');
    await expect(saveCustomerRates(merchantId, partnerId, [...rates, { ...rates[2], id: 'conflict' }])).rejects.toThrow();
  });
  it('keeps free customer delivery when issuing a carrier waybill and reflects duplicate/late states safely', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ providerReference: `SYNTHETIC-${suffix}` }), { status: 201, headers: { 'content-type': 'application/json' } })));
    const result = await placeOrder(slug, input('الرياض', 0));
    await prisma.order.update({ where: { id: result.orderId }, data: { status: 'READY' } });
    const quotes = await quotePlatformDelivery(result.orderId); expect(quotes).toHaveLength(1);
    const shipment = await acceptDeliveryQuote(result.orderId, quotes[0].id);
    expect(shipment.trackingCode).toMatch(/^2\d{19}$/); expect(Number(shipment.fee)).toBe(20); expect(Number(shipment.collectionFee)).toBe(2);
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.recipient).toMatchObject({ shortAddress: 'RYSA1654', address: 'RYSA1654، شارع اختبار، مبنى 7', location: { lat: 24.7136, lng: 46.6753 } });
    expect(payload.amounts).toMatchObject({ deliveryFee: 20, customerDeliveryFee: 0, orderTotal: 100 }); expect(payload.payment.codAmount).toBe(100);
    for (const status of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'] as const) await applyShipmentState({ partnerId, shipmentId: shipment.id, actorType: 'PARTNER_API', status });
    expect(await applyShipmentState({ partnerId, shipmentId: shipment.id, actorType: 'PARTNER_API', status: 'DELIVERED' })).toMatchObject({ applied: false, reason: 'duplicate' });
    expect(await applyShipmentState({ partnerId, shipmentId: shipment.id, actorType: 'PARTNER_API', status: 'IN_TRANSIT' })).toMatchObject({ applied: false, reason: 'outdated' });
    const final = await prisma.order.findUniqueOrThrow({ where: { id: result.orderId }, include: { payment: true, delivery: true } });
    expect(final.status).toBe('DELIVERED'); expect(Number(final.deliveryFee)).toBe(0); expect(Number(final.total)).toBe(100); expect(Number(final.payment?.amount)).toBe(100); expect(final.delivery?.shortAddress).toBe('RYSA1654');
    expect(await prisma.codCollection.count({ where: { shipmentId: shipment.id } })).toBe(1);
    await expect(editOrder(merchantId, final.id, editOrderSchema.parse({ customerName: 'مستلم تجريبي', customerPhone: '+966500000000', customerShortAddress: 'ABCD1234', deliveryFee: 0 }))).rejects.toThrow('edited');
  });
  it('blocks a disabled company without falling back to a zero-priced order', async () => {
    await prisma.deliveryPartner.update({ where: { id: partnerId }, data: { isActive: false } });
    await expect(placeOrder(slug, input('الرياض', 0))).rejects.toThrow('لا تتوفر');
  });
});
