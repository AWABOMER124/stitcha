import { createHash, randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '@/lib/db/prisma';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors';
import { planBelongsToMarket, resolveMarket } from './market-pricing';
import { requireAvailableOffer } from './offer-policy';

const target = z.object({ merchantId: z.string().cuid(), planId: z.string().min(1).max(191) });
async function planForMerchant(tx: Prisma.TransactionClient, merchantId: string, planId: string) {
  const merchant = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { subscriptionMarket: true } });
  const plan = await tx.merchantPlan.findFirst({ where: { id: planId, isActive: true } });
  if (!plan || plan.code === 'FREE' || !planBelongsToMarket(plan.code, resolveMarket(merchant.subscriptionMarket))) throw new ValidationError('اختر باقة مدفوعة من سوق نشاط التاجر.');
  const currency = merchant.subscriptionMarket === 'SA' ? 'SAR' : 'USD';
  if (plan.currency !== currency) throw new ValidationError('عملة الباقة لا تطابق بلد نشاط المتجر.');
  return { plan, currency };
}
async function noPendingPayment(tx: Prisma.TransactionClient, merchantId: string) {
  const attempt = await tx.onlineCheckoutAttempt.findFirst({ where: { merchantId, purpose: 'SUBSCRIPTION', status: { in: ['CREATING','UNKNOWN','READY','DECLINED'] } } });
  const transfer = await tx.merchantSubscriptionPayment.findFirst({ where: { merchantId, status: 'PENDING' } });
  const subscription = await tx.merchantSubscription.findUnique({ where: { merchantId } });
  if (attempt || transfer || subscription?.externalSubscriptionId && subscription.status !== 'CANCELLED') throw new ConflictError('توجد عملية سداد أو اشتراك متجدد قائم. راجعها قبل تغيير الاشتراك.');
}
export async function grantMerchantPlan(input: unknown, actorId: string) {
  const data = target.extend({ days: z.coerce.number().int().min(1).max(366), reason: z.string().trim().min(3).max(500), clearOverrides: z.boolean().default(false) }).parse(input);
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${data.merchantId} FOR UPDATE`;
    const { plan, currency } = await planForMerchant(tx, data.merchantId, data.planId);
    await noPendingPayment(tx, data.merchantId);
    const now = new Date(), end = new Date(now.getTime() + data.days * 86400_000);
    const values = { planId: plan.id, status: 'ACTIVE' as const, billingInterval: 'CUSTOM' as const, billingProvider: 'platform_grant', startsAt: now, currentPeriodStartsAt: now, currentPeriodEndsAt: end,
      priceOverride: 0, currencyOverride: currency, trialEndsAt: null, trialStartedAt: null, graceEndsAt: null, cancelledAt: null, cancelAtPeriodEnd: false, externalSubscriptionId: null, externalCustomerId: null,
      ...(data.clearOverrides ? { entitlementOverrides: Prisma.DbNull } : {}) };
    const subscription = await tx.merchantSubscription.upsert({ where: { merchantId: data.merchantId }, update: values, create: { merchantId: data.merchantId, ...values } });
    await tx.merchantSubscriptionEvent.create({ data: { merchantId: data.merchantId, subscriptionId: subscription.id, type: 'subscription.granted', source: 'platform_grant', actorId, metadata: { planId: plan.id, days: data.days, reason: data.reason, endsAt: end.toISOString() } } });
    return { endsAt: end.toISOString() };
  });
}
export async function createSubscriptionOffer(input: unknown, actorId: string) {
  const data = target.extend({ amount: z.coerce.number().positive().max(1_000_000).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.000001, 'السعر يقبل منزلتين عشريتين.'), billingInterval: z.enum(['MONTHLY','YEARLY']), validDays: z.coerce.number().int().min(1).max(30) }).parse(input);
  const token = randomBytes(32).toString('base64url'), tokenHash = createHash('sha256').update(token).digest('hex');
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${data.merchantId} FOR UPDATE`;
    const { plan, currency } = await planForMerchant(tx, data.merchantId, data.planId);
    const offer = await tx.merchantSubscriptionOffer.create({ data: { merchantId: data.merchantId, planId: plan.id, amount: data.amount, currency, billingInterval: data.billingInterval, tokenHash, expiresAt: new Date(Date.now() + data.validDays * 86400_000), createdById: actorId } });
    await tx.merchantSubscriptionEvent.create({ data: { merchantId: data.merchantId, type: 'subscription.offer_created', source: 'platform', actorId, metadata: { offerId: offer.id, amount: data.amount, currency, planId: plan.id } } });
  });
  return { path: `/subscription/offer/${token}` };
}
export async function openSubscriptionOffer(merchantId: string, token: string) {
  const offer = await getSubscriptionOffer(merchantId, token);
  return createOfferCheckoutRequest(merchantId, offer.id);
}
export async function getSubscriptionOffer(merchantId: string, token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new NotFoundError('Subscription offer');
  const offer = await prisma.merchantSubscriptionOffer.findUnique({ where: { tokenHash: createHash('sha256').update(token).digest('hex') }, include: { plan: { select: { name: true, code: true } } } });
  if (!offer || offer.merchantId !== merchantId) throw new NotFoundError('Subscription offer');
  return offer;
}
export async function createOfferCheckoutRequest(merchantId: string, offerId: string) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${merchantId} FOR UPDATE`;
    const offer = await requireAvailableOffer(tx, offerId, merchantId);
    if (!offer) throw new NotFoundError('Subscription offer');
    await planForMerchant(tx, merchantId, offer.planId);
    const existing = await tx.merchantPlanChangeRequest.findFirst({ where: { merchantId, offerId, status: { in: ['PENDING','CONTACTED'] } }, orderBy: { createdAt: 'desc' } });
    if (existing) return existing;
    await noPendingPayment(tx, merchantId);
    await tx.merchantPlanChangeRequest.updateMany({ where: { merchantId, status: { in: ['PENDING','CONTACTED'] } }, data: { status: 'CANCELLED', requestKey: null, resolvedAt: new Date() } });
    return tx.merchantPlanChangeRequest.create({ data: { merchantId, targetPlanId: offer.planId, offerId, billingInterval: offer.billingInterval, quotedAmount: offer.amount, quotedCurrency: offer.currency } });
  });
}
