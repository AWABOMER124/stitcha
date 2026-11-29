import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import prisma from '@/lib/db/prisma';
import type { BusinessContext } from './session';
import { businessSalesCreate, businessSalesUpdate, businessSalesDetail, businessSalesList, businessSalesDecision, businessSalesProducts, salesAuth } from './sales';
vi.mock('@/modules/paymob-payments/market-payments.service', () => ({ getMerchantOnlinePaymentStatus: vi.fn().mockResolvedValue({ ready: false }) }));
if (!process.env.DATABASE_URL?.includes('/wasla_comms_test')) throw new Error('Isolated database required');
const suffix = randomUUID();
let merchant: string, plan: string, owner: string, staff: string, otherStaff: string, product: string;
let context: BusinessContext;
const quote = () => ({ customerName: 'عميل تجربة الجوال', customerPhone: '+966500000001', items: [{ productId: product, quantity: 2, unitPrice: 90 }], deliveryFee: 20, expiryHours: 48, paymentMethod: 'ONLINE', deliveryMethod: 'MERCHANT_DELIVERY' });
const key = () => randomUUID().replaceAll('-', '');
beforeAll(async () => {
 const m = await prisma.merchant.create({ data: { name: 'Synthetic mobile sales', slug: 'mobile-sales-' + suffix, businessType: 'RETAIL', status: 'ACTIVE', currency: 'SAR', subscriptionMarket: 'SA' } }); merchant = m.id;
 const p = await prisma.merchantPlan.create({ data: { code: 'MOBILE_TEST_' + suffix, name: 'Synthetic Business', entitlements: { assistedSales: true }, isPublic: false } }); plan = p.id;
 await prisma.merchantSubscription.create({ data: { merchantId: merchant, planId: plan, status: 'ACTIVE' } });
 for (const label of ['owner', 'staff', 'other']) {
  const u = await prisma.user.create({ data: { email: `mobile-${label}-${suffix}@example.test`, role: label === 'owner' ? 'MERCHANT_OWNER' : 'CASHIER', merchantUsers: { create: { merchantId: merchant, role: label === 'owner' ? 'MERCHANT_OWNER' : 'CASHIER', isOwner: label === 'owner' } } } });
  if (label === 'owner') owner = u.id; else if (label === 'staff') staff = u.id; else otherStaff = u.id;
 }
 const category = await prisma.category.create({ data: { merchantId: merchant, name: 'Synthetic', slug: suffix } });
 const prod = await prisma.product.create({ data: { merchantId: merchant, categoryId: category.id, name: 'منتج تجربة', slug: suffix, price: 100 } }); product = prod.id;
 context = { id: 'merchant:' + merchant, kind: 'merchant', merchantId: merchant, branchId: null, name: 'Synthetic mobile sales', role: 'CASHIER', permissions: ['orders:create', 'orders:read'] };
}, 30000);
afterAll(async () => {
 if (merchant) {
  await prisma.salesQuote.deleteMany({ where: { merchantId: merchant } });
  await prisma.order.deleteMany({ where: { merchantId: merchant } });
  await prisma.merchant.delete({ where: { id: merchant } });
 }
 await prisma.user.deleteMany({ where: { id: { in: [owner, staff, otherStaff].filter(Boolean) } } });
 if (plan) await prisma.merchantPlan.delete({ where: { id: plan } });
});
describe('mobile assisted sales', () => {
 it('serializes concurrent create retries into one quote and event', async () => {
  const body = { requestKey: key(), quote: quote() };
  const result = await Promise.all([businessSalesCreate(context, staff, body), businessSalesCreate(context, staff, body)]);
  expect(result[0].id).toBe(result[1].id); expect(result[0].total).toBe(200);
  expect(await prisma.salesQuoteEvent.count({ where: { quoteId: result[0].id, type: 'CREATED' } })).toBe(1);
  await expect(businessSalesCreate(context, staff, { ...body, quote: { ...quote(), deliveryFee: 21 } })).rejects.toThrow('بيانات مختلفة');
 });
 it('scopes retry IDs by user and denies another employee detail and edit', async () => {
  const body = { requestKey: key(), quote: quote() }, a = await businessSalesCreate(context, staff, body), b = await businessSalesCreate(context, otherStaff, body);
  expect(a.id).not.toBe(b.id);
  await expect(businessSalesDetail(context, otherStaff, a.id, 'https://synthetic.example')).rejects.toThrow();
  await expect(businessSalesUpdate(context, otherStaff, a.id, { version: 1, quote: quote() })).rejects.toThrow();
  const list = await businessSalesList(context, staff, new URL('https://synthetic.example'));
  expect(list.items.some(i => i.id === b.id)).toBe(false);
 });
 it('requires another approver above the discount limit and exposes a link only after approval', async () => {
  const a = await businessSalesCreate(context, staff, { requestKey: key(), quote: { ...quote(), items: [{ productId: product, quantity: 1, unitPrice: 80 }] } });
  expect(a.status).toBe('PENDING_APPROVAL');
  expect((await businessSalesDetail(context, staff, a.id, 'https://synthetic.example')).link).toBeNull();
  await expect(businessSalesDecision(context, staff, a.id, { version: 1, decision: 'APPROVE' })).rejects.toThrow();
  const ownerContext = { ...context, role: 'MERCHANT_OWNER', permissions: [] };
  await businessSalesDecision(ownerContext, owner, a.id, { version: 1, decision: 'APPROVE' });
  const detail = await businessSalesDetail(context, staff, a.id, 'https://synthetic.example');
  expect(detail.link).toMatch(/^https:\/\/synthetic.example\/pay\/[a-f0-9]{64}$/); expect(detail.message).toContain(detail.link);
 });
 it('changes negotiated price and payment method, rotates the old link and rejects stale revisions', async () => {
  const a = await businessSalesCreate(context, staff, { requestKey: key(), quote: quote() });
  const first = await businessSalesDetail(context, staff, a.id, 'https://synthetic.example');
  await businessSalesUpdate(context, staff, a.id, { version: first.version, quote: { ...quote(), paymentMethod: 'CASH', items: [{ productId: product, quantity: 2, unitPrice: 95 }] } });
  const next = await businessSalesDetail(context, staff, a.id, 'https://synthetic.example');
  expect(next.total).toBe(210); expect(next.paymentMethod).toBe('CASH'); expect(next.link).not.toBe(first.link);
  await expect(businessSalesUpdate(context, staff, a.id, { version: first.version, quote: quote() })).rejects.toThrow();
  await businessSalesDecision(context, staff, a.id, { version: next.version, decision: 'CANCEL' });
  expect((await businessSalesDetail(context, staff, a.id, 'https://synthetic.example')).link).toBeNull();
 });
 it('rejects empty staff roles, platform context and foreign product IDs before writing', async () => {
  expect(() => salesAuth({ ...context, permissions: [] }, staff, true)).toThrow();
  expect(() => salesAuth({ ...context, kind: 'platform', role: 'MERCHANT_OWNER' }, owner, true)).toThrow();
  await expect(businessSalesCreate(context, staff, { requestKey: key(), quote: { ...quote(), items: [{ productId: 'cm00000000000000000000001', quantity: 1, unitPrice: 1 }] } })).rejects.toThrow();
  const products = await businessSalesProducts(context, staff, new URL('https://synthetic.example?q=منتج'));
  expect(products.items.map(p => p.id)).toEqual([product]);
 });
 it('can resend a pending online order link but hides it once paid', async () => {
  const sale = await businessSalesCreate(context, staff, { requestKey: key(), quote: quote() });
  const customer = await prisma.customer.create({ data: { merchantId: merchant, name: 'Synthetic pending customer', phone: '+966500000002' } });
  const order = await prisma.order.create({ data: { merchantId: merchant, customerId: customer.id, orderNumber: '1' + Date.now() + key().slice(0, 6), customerName: 'Synthetic pending customer', paymentMethod: 'ONLINE', deliveryMethod: 'PICKUP', subtotal: 180, deliveryFee: 20, total: 200, payment: { create: { method: 'ONLINE', status: 'PENDING', amount: 200 } } } });
  await prisma.salesQuote.update({ where: { id: sale.id }, data: { orderId: order.id, status: 'CONVERTED' } });
  const pending = await businessSalesDetail(context, staff, sale.id, 'https://synthetic.example');
  expect(pending.state).toBe('CONVERTED'); expect(pending.link).toContain('/pay/'); expect(pending.canEdit).toBe(false);
  await prisma.payment.update({ where: { orderId: order.id }, data: { status: 'FAILED' } });
  const failed = await businessSalesDetail(context, staff, sale.id, 'https://synthetic.example');
  expect(failed.state).toBe('PAYMENT_FAILED'); expect(failed.link).toBeNull();
  // Synthetic database-only payment state; no provider call or real charge.
  await prisma.payment.update({ where: { orderId: order.id }, data: { status: 'COMPLETED' } });
  const paid = await businessSalesDetail(context, staff, sale.id, 'https://synthetic.example');
  expect(paid.state).toBe('PAID'); expect(paid.link).toBeNull();
 });
});
