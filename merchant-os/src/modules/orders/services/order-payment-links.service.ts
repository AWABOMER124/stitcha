import { randomBytes } from 'node:crypto';
import prisma from '@/lib/db/prisma';
import { BusinessRuleError, NotFoundError } from '@/lib/errors';
import { createMarketOrderCheckout, getMerchantOnlinePaymentStatus } from '@/modules/paymob-payments/market-payments.service';

export async function prepareOrderPaymentLink(merchantId: string, orderId: string, userId: string) {
  if (!(await getMerchantOnlinePaymentStatus(merchantId)).ready) throw new BusinessRuleError('الدفع الإلكتروني غير جاهز لهذا المتجر.');
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM sales_quotes WHERE "orderId" = ${orderId} AND "merchantId" = ${merchantId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} AND "merchantId" = ${merchantId} FOR UPDATE`;
    const order = await tx.order.findFirst({ where: { id: orderId, merchantId }, include: { payment: true, customer: true, merchant: true, salesQuote: true } });
    if (!order) throw new NotFoundError('الطلب');
    if (order.status !== 'NEW' || order.paymentMethod !== 'ONLINE' || order.payment?.method !== 'ONLINE' || order.payment.status !== 'PENDING') throw new BusinessRuleError('الرابط متاح للطلب الجديد بانتظار الدفع الإلكتروني.');
    let token = order.paymentLinkToken;
    if (!order.salesQuote && !token) {
      token = randomBytes(32).toString('hex');
      await tx.order.update({ where: { id: order.id }, data: { paymentLinkToken: token } });
      await tx.orderStatusHistory.create({ data: { orderId, status: order.status, changedById: userId, note: 'تجهيز رابط دفع خاص بالمبلغ المثبت' } });
    }
    let phone = (order.customerPhone || order.customer.phone || '').replace(/\D/g, '').replace(/^00/, '');
    if (order.merchant.subscriptionMarket === 'SA' && /^0?5\d{8}$/.test(phone)) phone = `966${phone.replace(/^0/, '')}`;
    if (order.merchant.subscriptionMarket === 'SD' && /^09\d{8}$/.test(phone)) phone = `249${phone.slice(1)}`;
    return { path: order.salesQuote ? `/pay/${order.salesQuote.token}` : `/pay/order/${token}`, total: Number(order.total), currency: order.merchant.currency,
      customerName: order.customerName || order.customer.name, customerPhone: phone, storeName: order.merchant.name };
  });
}

export async function checkoutOrderPaymentLink(token: string, origin: string) {
  const order = await prisma.order.findUnique({ where: { paymentLinkToken: token }, include: { payment: true, merchant: true } });
  if (!order || order.merchant.status !== 'ACTIVE') throw new NotFoundError('رابط الدفع');
  if (order.paymentMethod !== 'ONLINE' || order.payment?.method !== 'ONLINE' || ['CANCELLED', 'REJECTED'].includes(order.status)) throw new BusinessRuleError('هذا الطلب غير متاح للدفع الإلكتروني.');
  if (order.payment.status === 'COMPLETED') return { completed: true };
  if (order.status !== 'NEW' || order.payment.status !== 'PENDING') throw new BusinessRuleError('راجع المتجر لمعرفة حالة الدفع.');
  const checkout = await createMarketOrderCheckout({ merchantId: order.merchantId, orderId: order.id, origin, returnPath: `/pay/order/${token}` });
  return { checkoutUrl: checkout.checkoutUrl };
}
