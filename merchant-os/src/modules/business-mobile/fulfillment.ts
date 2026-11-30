import { z } from 'zod';
import prisma from '@/lib/db/prisma';
import { BusinessRuleError, ConflictError, NotFoundError } from '@/lib/errors';
import { updateOrderStatus } from '@/modules/orders/services/orders.service';
import { quotePlatformDelivery, acceptDeliveryQuote } from '@/modules/delivery-partners/services/delivery-operations.service';
import { merchantWaybill, supportsPartnerWaybill } from '@/modules/delivery-partners/services/partner-waybill.service';
import { merchantOrdersScope } from './queries';
import { requireBusinessPermission, type BusinessContext } from './session';

const next: Record<string, string[]> = { NEW: ['ACCEPTED', 'REJECTED', 'CANCELLED'], ACCEPTED: ['PREPARING', 'CANCELLED'], PREPARING: ['READY', 'CANCELLED'], READY: ['OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'], OUT_FOR_DELIVERY: ['DELIVERED', 'CANCELLED'] };
export function orderOperations(row: { status: string; deliveryMethod: string; paymentMethod: string; payment: { method: string; status: string } | null; platformShipment: { status: string } | null }, canWrite: boolean) {
 if (!canWrite) return [];
 const unpaid = !row.payment || row.payment.method !== row.paymentMethod || row.payment.method !== 'CASH' && row.payment.status !== 'COMPLETED';
 return (next[row.status] ?? []).filter(status => {
  if (unpaid && !['REJECTED', 'CANCELLED'].includes(status)) return false;
  if (row.platformShipment && ['OUT_FOR_DELIVERY', 'DELIVERED'].includes(status)) return false;
  if (row.platformShipment && ['REJECTED', 'CANCELLED'].includes(status)) return false;
  if (row.deliveryMethod === 'PICKUP' && status === 'OUT_FOR_DELIVERY') return false;
  return true;
 });
}
async function owned(context: BusinessContext, id: string, write = false) {
 const scope = merchantOrdersScope(context);
 if (write) requireBusinessPermission(context, 'orders:update');
 const row = await prisma.order.findFirst({ where: { ...scope, id }, include: {
  payment: { select: { method: true, status: true } }, statusHistory: { orderBy: { createdAt: 'desc' }, take: 30, select: { status: true, createdAt: true, note: true } },
  delivery: { select: { city: true, area: true, shortAddress: true } },
  platformShipment: { include: { partner: { select: { name: true, providerConfig: { select: { outboundWebhookUrl: true } } } }, events: { orderBy: { occurredAt: 'desc' }, take: 30, select: { status: true, occurredAt: true } } } },
 } });
 if (!row) throw new NotFoundError('الطلب غير موجود.');
 return row;
}
function shippingEnabled() { if (process.env.PLATFORM_DELIVERY_ENABLED !== 'true') throw new BusinessRuleError('الشحن غير متاح حاليًا.'); }
function deliveryScope(context: BusinessContext) { return { merchantId: context.merchantId!, ...(context.branchId ? { branchId: context.branchId } : {}) }; }
export async function fulfillmentDetails(context: BusinessContext, id: string) {
 const row = await owned(context, id), shipment = row.platformShipment;
 const canWrite = context.role === 'MERCHANT_OWNER' || context.permissions.includes('orders:update');
 const paid = row.payment?.method === row.paymentMethod && (row.payment?.method === 'CASH' || row.payment?.status === 'COMPLETED');
 return { actions: orderOperations(row, canWrite), status: row.status, paymentMethod: row.paymentMethod, paymentStatus: row.payment?.status,
  deliveryMethod: row.deliveryMethod, customerCity: row.delivery?.city, customerDistrict: row.delivery?.area, customerShortAddress: row.delivery?.shortAddress,
  canChooseCarrier: canWrite && process.env.PLATFORM_DELIVERY_ENABLED === 'true' && paid && ['ACCEPTED', 'PREPARING', 'READY'].includes(row.status) && row.deliveryMethod !== 'PICKUP' && !shipment,
  shipment: shipment ? { status: shipment.status, trackingCode: shipment.trackingCode, carrier: shipment.partner.name, events: shipment.events,
   canPrint: Boolean(shipment.providerReference && supportsPartnerWaybill(shipment.partner.providerConfig?.outboundWebhookUrl)) } : null,
  history: row.statusHistory };
}
export async function changeFulfillmentStatus(context: BusinessContext, userId: string, id: string, input: unknown) {
 const data = z.object({ expectedStatus: z.string().min(1).max(30), status: z.enum(['ACCEPTED', 'REJECTED', 'CANCELLED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED']) }).strict().parse(input);
 const row = await owned(context, id, true);
 if (row.status !== data.expectedStatus) throw new ConflictError('تغير الطلب. حدّث التفاصيل قبل المتابعة.');
 if (!orderOperations(row, true).includes(data.status)) throw new BusinessRuleError('هذه الخطوة غير متاحة لحالة الطلب أو الدفع الحالية.');
 await updateOrderStatus(context.merchantId!, id, data.status, undefined, userId, context.branchId ?? undefined, row.status, true);
 return { updated: true };
}
export async function fulfillmentCarriers(context: BusinessContext, id: string) {
 shippingEnabled(); const row = await owned(context, id, true);
 if (!(await fulfillmentDetails(context, id)).canChooseCarrier) throw new BusinessRuleError('أكمل قبول الطلب وتأكيد الدفع قبل اختيار الشركة.');
 const quotes = await quotePlatformDelivery(row.id, deliveryScope(context));
 return { items: quotes.map(q => ({ quoteId: q.id, carrier: q.partner.name, fee: q.fee.toString(), currency: q.currency, expiresAt: q.expiresAt })) };
}
export async function chooseFulfillmentCarrier(context: BusinessContext, id: string, input: unknown) {
 shippingEnabled(); const data = z.object({ quoteId: z.string().cuid() }).strict().parse(input);
 await owned(context, id, true);
 if (!(await fulfillmentDetails(context, id)).canChooseCarrier) throw new BusinessRuleError('الشحنة موجودة أو تغيرت حالة الطلب. حدّث التفاصيل.');
 await acceptDeliveryQuote(id, data.quoteId, deliveryScope(context));
 return { requested: true };
}
export async function fulfillmentWaybill(context: BusinessContext, id: string) {
 await owned(context, id);
 return merchantWaybill(context.merchantId!, id, false, context.branchId ?? undefined);
}
