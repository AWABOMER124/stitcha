import prisma from '@/lib/db/prisma';
import { ConflictError } from '@/lib/errors';

/** Reserve under the same order lock as payment-method edits, before contacting a provider. */
export async function reserveOrderCheckout(merchantId: string, orderId: string, amount: number) {
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} AND "merchantId" = ${merchantId} FOR UPDATE`;
    const order = await tx.order.findFirst({ where: { id: orderId, merchantId }, include: { payment: true } });
    if (!order?.payment || order.status !== 'NEW' || order.paymentMethod !== 'ONLINE' || order.payment.method !== 'ONLINE'
      || order.payment.status !== 'PENDING' || Number(order.payment.amount) !== amount || Number(order.total) !== amount) {
      throw new ConflictError('تغيرت حالة الطلب أو طريقة دفعه. حدّث الصفحة قبل المتابعة.');
    }
    const previous = order.payment.metadata;
    const metadata = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
    if (!metadata.onlineCheckoutStartedAt) await tx.payment.update({ where: { id: order.payment.id }, data: { metadata: { ...metadata, onlineCheckoutStartedAt: new Date().toISOString() } } });
  });
}
