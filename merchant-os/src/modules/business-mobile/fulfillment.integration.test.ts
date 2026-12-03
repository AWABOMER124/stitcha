import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import prisma from '@/lib/db/prisma';
import { encryptSecret } from '@/lib/crypto/secret';
import * as orders from '@/modules/orders/repositories/orders.repository';
import { applyShipmentState } from '@/modules/delivery-partners/services/shipment-state.service';
import { fulfillmentDetails, changeFulfillmentStatus, fulfillmentCarriers, chooseFulfillmentCarrier, fulfillmentWaybill } from './fulfillment';
import { acceptDeliveryQuote } from '@/modules/delivery-partners/services/delivery-operations.service';
import type { BusinessContext } from './session';
if (!process.env.DATABASE_URL?.includes('/wasla_comms_test')) throw new Error('Isolated database required');
const suffix = randomUUID(), pdf = Buffer.from('%PDF-1.4\n% synthetic carrier byte-preservation fixture\n%%EOF');
let merchant: string, other: string, branch: string, user: string, product: string, customer: string, partner: string;
let context: BusinessContext;
beforeAll(async () => {
 process.env.PLATFORM_DELIVERY_ENABLED = 'true'; process.env.SECRETS_ENCRYPTION_KEY = 'synthetic-business-fulfillment-only';
 merchant = (await prisma.merchant.create({ data: { name: 'Synthetic mobile fulfillment', slug: suffix, businessType: 'RETAIL', status: 'ACTIVE', currency: 'SAR', subscriptionMarket: 'SA', phone: '+966500000001', address: 'عنوان اختبار المتجر' } })).id;
 other = (await prisma.merchant.create({ data: { name: 'Synthetic other', slug: 'other-' + suffix, businessType: 'RETAIL', status: 'ACTIVE' } })).id;
 branch = (await prisma.branch.create({ data: { merchantId: merchant, name: 'الفرع التجريبي', isMain: true, phone: '+966500000001', address: 'عنوان فرع الاختبار', lat: 24.7, lng: 46.6 } })).id;
 user = (await prisma.user.create({ data: { email: suffix + '@example.test', role: 'CASHIER', merchantUsers: { create: { merchantId: merchant, branchId: branch, role: 'CASHIER' } } } })).id;
 customer = (await prisma.customer.create({ data: { merchantId: merchant, name: 'عميل تجريبي', phone: '+966500000002' } })).id;
 const category = await prisma.category.create({ data: { merchantId: merchant, name: 'Synthetic', slug: suffix } });
 product = (await prisma.product.create({ data: { merchantId: merchant, categoryId: category.id, name: 'Synthetic product', slug: suffix, price: 100, inventoryItem: { create: { merchantId: merchant, quantity: 100 } } } })).id;
 partner = (await prisma.deliveryPartner.create({ data: { name: 'Synthetic Qiad carrier', slug: suffix, status: 'ACTIVE', appStatus: 'PUBLISHED', supportsCod: true,
  providerConfig: { create: { providerKey: 'PARTNER_HTTP_V1', market: 'SA', integrationMode: 'APP_V1', isActive: true, clientId: suffix, clientSecretHash: 'synthetic', outboundWebhookUrl: 'https://carrier.example/api/method/qiad_logistics.wassla_webhooks.receive', approvedOrigin: 'https://carrier.example', webhookSigningSecret: encryptSecret('synthetic-carrier-signature') } },
  merchantConnections: { create: { merchantId: merchant, providerSyncStatus: 'READY', isActive: true, scopes: ['shipping.read_write'] } },
 } })).id;
 const area = await prisma.deliveryPartnerServiceArea.create({ data: { partnerId: partner, name: 'الرياض', code: suffix, state: 'الرياض', allCities: true, allDistricts: true } });
 await prisma.deliveryPartnerPricingRule.create({ data: { partnerId: partner, serviceAreaId: area.id, baseFee: 20, currency: 'SAR' } });
 context = { id: 'merchant:' + merchant, kind: 'merchant', name: 'Synthetic', role: 'CASHIER', merchantId: merchant, branchId: branch, permissions: ['orders:read', 'orders:update'] };
 vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: unknown) => String(url).includes('download_waybill')
  ? new Response(pdf, { headers: { 'content-type': 'application/pdf' } })
  : new Response(JSON.stringify({ providerReference: 'SYNTHETIC-' + randomUUID() }), { status: 201, headers: { 'content-type': 'application/json' } })));
}, 30000);
afterAll(() => { vi.unstubAllGlobals(); delete process.env.PLATFORM_DELIVERY_ENABLED; });
async function order(method: 'CASH' | 'ONLINE' = 'CASH', assigned: string | undefined = branch) {
 return orders.create(merchant, { customerId: customer, branchId: assigned, orderNumber: '1' + Date.now() + randomUUID().replaceAll('-', '').slice(0, 6), subtotal: 100, deliveryFee: 0, total: 100,
  deliveryMethod: 'MERCHANT_DELIVERY', paymentMethod: method, customerName: 'عميل تجريبي', customerPhone: '+966500000002', customerState: 'الرياض', customerCity: 'الرياض', customerDistrict: 'النرجس', customerAddress: 'عنوان اختبار مبنى ١', customerShortAddress: 'ABCD1234', deliveryLat: 24.7, deliveryLng: 46.6,
  items: [{ productId: product, productSnapshot: { name: 'Synthetic', price: 100 }, quantity: 1, unitPrice: 100, total: 100 }] });
}
describe('mobile order fulfillment', () => {
 it('enforces branch, merchant, platform and read-only isolation', async () => {
  const row = await order();
  await expect(fulfillmentDetails({ ...context, branchId: 'another-branch' }, row.id)).rejects.toThrow();
  await expect(fulfillmentDetails({ ...context, merchantId: other, branchId: null }, row.id)).rejects.toThrow();
  await expect(fulfillmentDetails({ ...context, kind: 'platform', role: 'MERCHANT_OWNER' }, row.id)).rejects.toThrow();
  const reader = { ...context, permissions: ['orders:read'] };
  expect((await fulfillmentDetails(reader, row.id)).actions).toEqual([]);
  await expect(changeFulfillmentStatus(reader, user, row.id, { expectedStatus: 'NEW', status: 'ACCEPTED' })).rejects.toThrow();
 });
 it('blocks unpaid online acceptance and stale/invalid state changes', async () => {
  const online = await order('ONLINE');
  expect((await fulfillmentDetails(context, online.id)).actions).not.toContain('ACCEPTED');
  await expect(changeFulfillmentStatus(context, user, online.id, { expectedStatus: 'NEW', status: 'ACCEPTED' })).rejects.toThrow();
  await prisma.payment.delete({ where: { orderId: online.id } });
  expect((await fulfillmentDetails(context, online.id)).actions).not.toContain('ACCEPTED');
  const row = await order();
  await expect(changeFulfillmentStatus(context, user, row.id, { expectedStatus: 'READY', status: 'DELIVERED' })).rejects.toThrow();
  await expect(changeFulfillmentStatus(context, user, row.id, { expectedStatus: 'NEW', status: 'READY' })).rejects.toThrow();
 });
 it('accepts, prepares and ships only through installed eligible carriers and preserves customer total', async () => {
  const row = await order();
  await expect(fulfillmentCarriers(context, row.id)).rejects.toThrow();
  for (const [expectedStatus, status] of [['NEW', 'ACCEPTED'], ['ACCEPTED', 'PREPARING'], ['PREPARING', 'READY']]) await changeFulfillmentStatus(context, user, row.id, { expectedStatus, status });
  const carriers = await fulfillmentCarriers(context, row.id); expect(carriers.items).toHaveLength(1); expect(carriers.items[0].carrier).toBe('Synthetic Qiad carrier');
  await expect(acceptDeliveryQuote(row.id, carriers.items[0].quoteId, { merchantId: merchant, branchId: 'foreign-branch' })).rejects.toThrow();
  await chooseFulfillmentCarrier(context, row.id, { quoteId: carriers.items[0].quoteId });
  const shipment = await prisma.platformShipment.findUniqueOrThrow({ where: { orderId: row.id } });
  expect((await fulfillmentDetails(context, row.id)).shipment?.trackingCode).toMatch(/^2\d{19}$/);
  expect(Number((await prisma.order.findUniqueOrThrow({ where: { id: row.id } })).total)).toBe(100);
  await expect(chooseFulfillmentCarrier(context, row.id, { quoteId: carriers.items[0].quoteId })).rejects.toThrow();
  await expect(changeFulfillmentStatus(context, user, row.id, { expectedStatus: 'READY', status: 'DELIVERED' })).rejects.toThrow();
  await expect(orders.updateStatus(merchant, row.id, 'DELIVERED', undefined, user, 'READY', branch, true)).rejects.toThrow('شركة الشحن');
  await prisma.platformShipment.update({ where: { id: shipment.id }, data: { providerReference: 'SYNTHETIC-CARRIER-PDF' } });
  const label = await fulfillmentWaybill(context, row.id); expect(Buffer.from(label.bytes)).toEqual(pdf);
  const labelRequest = vi.mocked(fetch).mock.calls.find(c => String(c[0]).includes('download_waybill'));
  expect(labelRequest?.[1]?.headers).toHaveProperty('x-wasla-signature');
  for (const status of ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'] as const) await applyShipmentState({ partnerId: partner, shipmentId: shipment.id, actorType: 'PARTNER_API', status });
  const detail = await fulfillmentDetails(context, row.id); expect(detail.status).toBe('DELIVERED'); expect(detail.shipment?.events[0].status).toBe('DELIVERED');
  expect(await prisma.platformShipment.count({ where: { orderId: row.id } })).toBe(1);
 });
 it('rejects waybill and carrier access from a different branch', async () => {
  const row = await order(); const foreign = { ...context, branchId: 'foreign' };
  await expect(fulfillmentWaybill(foreign, row.id)).rejects.toThrow();
  await expect(fulfillmentCarriers(foreign, row.id)).rejects.toThrow();
 });
});
