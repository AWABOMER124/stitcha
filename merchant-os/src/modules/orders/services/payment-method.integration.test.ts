import { randomUUID, randomBytes } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import prisma from '@/lib/db/prisma';
import { createOrder, editOrder } from './orders.service';
import { prepareOrderPaymentLink, checkoutOrderPaymentLink } from './order-payment-links.service';
import { reserveOrderCheckout } from './payment-reservation';
import { createOrderSchema, editOrderSchema } from '../schemas/orders.schemas';

if (!process.env.DATABASE_URL?.includes('/wasla_comms_test')) throw Error('Requires isolated wasla_comms_test');
vi.mock('@/modules/paymob-payments/market-payments.service', () => ({ getMerchantOnlinePaymentStatus: vi.fn().mockResolvedValue({ ready: true }), createMarketOrderCheckout: vi.fn().mockResolvedValue({ checkoutUrl: 'https://synthetic.example/checkout' }) }));
const suffix = randomUUID();let merchantId: string, productId: string, userId: string;
const body = (paymentMethod: 'CASH' | 'ONLINE') => editOrderSchema.parse({ customerName: 'عميل تجربة', customerPhone: '+966500000000', deliveryFee: 0, paymentMethod });
async function order() {
  return createOrder(merchantId, createOrderSchema.parse({ customerName: 'عميل تجربة', customerPhone: '+966500000000', deliveryMethod: 'PICKUP', paymentMethod: 'CASH', items: [{ productId, quantity: 1 }] }));
}
beforeAll(async () => {
  const merchant = await prisma.merchant.create({ data: { name: 'Synthetic payment edits', slug: `payment-edits-${suffix}`, businessType: 'RETAIL', status: 'ACTIVE', subscriptionMarket: 'SA', currency: 'SAR' } });merchantId = merchant.id;
  userId = (await prisma.user.create({ data: { email: `payment-edits-${suffix}@example.test`, role: 'MERCHANT_OWNER' } })).id;
  const category = await prisma.category.create({ data: { merchantId, name: 'Test', slug: `payment-edits-${suffix}` } });
  productId = (await prisma.product.create({ data: { merchantId, categoryId: category.id, name: 'منتج تجربة', slug: `payment-edits-${suffix}`, price: 150 } })).id;
  await prisma.inventoryItem.create({ data: { merchantId, productId, quantity: 50, trackInventory: true } });
});
afterAll(async () => {
  await prisma.salesQuote.deleteMany({ where: { merchantId } });await prisma.onlineCheckoutAttempt.deleteMany({ where: { merchantId } });await prisma.order.deleteMany({ where: { merchantId } });await prisma.merchant.delete({ where: { id: merchantId } });await prisma.user.delete({ where: { id: userId } });
});
describe('order payment edits and private links', () => {
  it('switches both method fields and reuses one private link without reserving stock twice', async () => {
    const first = await order();await editOrder(merchantId, first.id, body('ONLINE'), userId);
    const inventory = await prisma.inventoryItem.findFirstOrThrow({ where: { merchantId, productId } });
    const [a, b] = await Promise.all([prepareOrderPaymentLink(merchantId, first.id, userId), prepareOrderPaymentLink(merchantId, first.id, userId)]);
    expect(a.path).toBe(b.path);expect(a.path).toMatch(/^\/pay\/order\/[a-f0-9]{64}$/);
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: first.id }, include: { payment: true } });expect(updated.paymentMethod).toBe('ONLINE');expect(updated.payment?.method).toBe('ONLINE');
    expect((await prisma.inventoryItem.findUniqueOrThrow({ where: { id: inventory.id } })).quantity).toBe(inventory.quantity);
    await expect(prisma.order.update({ where: { id: first.id }, data: { total: 1 } })).rejects.toThrow('ORDER_PAYMENT_AMOUNT_LOCKED');
    await editOrder(merchantId, first.id, body('CASH'), userId);await expect(checkoutOrderPaymentLink(updated.paymentLinkToken!, 'https://synthetic.example')).rejects.toThrow();
    await editOrder(merchantId, first.id, body('ONLINE'), userId);expect((await prepareOrderPaymentLink(merchantId, first.id, userId)).path).toBe(a.path);
    await expect(editOrder('another-merchant', first.id, body('CASH'), userId)).rejects.toThrow();
  });
  it('serializes the start of checkout against switching to cash', async () => {
    const first = await order();await editOrder(merchantId, first.id, body('ONLINE'), userId);
    const results = await Promise.allSettled([reserveOrderCheckout(merchantId, first.id, 150), editOrder(merchantId, first.id, body('CASH'), userId)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const current = await prisma.order.findUniqueOrThrow({ where: { id: first.id }, include: { payment: true } });
    if (results[0].status === 'fulfilled') { expect(current.paymentMethod).toBe('ONLINE');await expect(editOrder(merchantId, first.id, body('CASH'), userId)).rejects.toThrow('محاولة دفع'); }
    else expect(current.paymentMethod).toBe('CASH');
  });
  it('blocks paid orders and provider attempts', async () => {
    const paid = await order();await prisma.payment.update({ where: { orderId: paid.id }, data: { status: 'COMPLETED', paidAt: new Date() } });await expect(editOrder(merchantId, paid.id, body('ONLINE'), userId)).rejects.toThrow('التحصيل');
    const pending = await order();await editOrder(merchantId, pending.id, body('ONLINE'), userId);
    await prisma.onlineCheckoutAttempt.create({ data: { provider: 'paymob', merchantId, purpose: 'ORDER', referenceId: pending.id, amountMinor: BigInt(15000), currency: 'SAR', mode: 'TEST', integrationIds: [], expiresAt: new Date(Date.now() + 60000) } });
    await expect(editOrder(merchantId, pending.id, body('CASH'), userId)).rejects.toThrow('محاولة دفع');
  });
  it('keeps a converted sales quote in sync and reuses its original customer link', async () => {
    const first = await order();const token = randomBytes(32).toString('hex');
    const quote = await prisma.salesQuote.create({ data: { merchantId, createdById: userId, token, orderId: first.id, status: 'CONVERTED', customerName: 'عميل تجربة', customerPhone: '+966500000000', currency: 'SAR', items: [{ productId, name: 'منتج تجربة', quantity: 1, unitPrice: 150, total: 150, listPrice: 150, sku: null }], subtotal: 150, deliveryFee: 0, total: 150, discountPercent: 0, paymentMethod: 'CASH', deliveryMethod: 'PICKUP', expiresAt: new Date(Date.now() + 86400000) } });
    await editOrder(merchantId, first.id, body('ONLINE'), userId);
    expect(await prisma.salesQuote.findUniqueOrThrow({ where: { id: quote.id } })).toMatchObject({ paymentMethod: 'ONLINE', version: 2, token });
    expect((await prepareOrderPaymentLink(merchantId, first.id, userId)).path).toBe(`/pay/${token}`);
  });
});
