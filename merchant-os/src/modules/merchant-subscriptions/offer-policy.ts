import type { Prisma } from '@prisma/client';
import { ConflictError, ValidationError } from '@/lib/errors';

export async function requireAvailableOffer(tx: Prisma.TransactionClient, offerId: string | null | undefined, merchantId: string) {
  if (!offerId) return;
  const offer = await tx.merchantSubscriptionOffer.findFirst({ where: { id: offerId, merchantId } });
  if (!offer || offer.redeemedAt || offer.revokedAt || offer.expiresAt <= new Date()) throw new ConflictError('الرابط الخاص مستخدم أو انتهت صلاحيته. اطلب رابطًا جديدًا.');
  return offer;
}

/** Call inside the merchant-locked payment transaction, after verifying funds.
 * Expiry limits starting checkout, not a callback for an already-started payment. */
export async function redeemSubscriptionOffer(tx: Prisma.TransactionClient, request: { id: string; merchantId: string; targetPlanId: string; offerId?: string | null; quotedAmount?: unknown; quotedCurrency?: string | null }) {
  if (!request.offerId) return;
  const offer = await tx.merchantSubscriptionOffer.findUnique({ where: { id: request.offerId } });
  if (!offer || offer.merchantId !== request.merchantId || offer.planId !== request.targetPlanId || Number(offer.amount) !== Number(request.quotedAmount) || offer.currency !== request.quotedCurrency) throw new ValidationError('عرض الاشتراك لا يطابق عملية السداد.');
  const changed = await tx.merchantSubscriptionOffer.updateMany({ where: { id: offer.id, redeemedAt: null, revokedAt: null }, data: { redeemedAt: new Date(), redeemedRequestId: request.id } });
  if (changed.count !== 1) throw new ConflictError('تم استخدام عرض الاشتراك بالفعل.');
}
