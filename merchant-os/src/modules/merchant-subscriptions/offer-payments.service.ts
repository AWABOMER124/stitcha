import type { Prisma } from '@prisma/client';
import prisma from '@/lib/db/prisma';
import { ConflictError, ValidationError } from '@/lib/errors';
import { toMinorUnits } from '@/services/payment-gateways/stripe.gateway';
import { planRequestQuote, planBelongsToMarket, resolveMarket } from './market-pricing';
import { redeemSubscriptionOffer } from './offer-policy';
import { evaluateMerchantReferralInTransaction } from '@/modules/merchant-referrals/merchant-referrals.service';
import { evaluateMarketerReferralInTransaction } from '@/modules/marketer-referrals/marketer-referrals.service';

export async function completeStripeOfferCheckout(object: Record<string, unknown>) {
  const meta = object.metadata as Record<string, string> | undefined;
  if (!meta?.merchant_id || !meta.plan_change_request_id || object.payment_status !== 'paid' || typeof object.id !== 'string' || typeof object.payment_intent !== 'string') throw new ValidationError('Incomplete prepaid subscription payment');
  return prisma.$transaction(async tx => {
    const merchantId = meta.merchant_id;
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${merchantId} FOR UPDATE`;
    const request = await tx.merchantPlanChangeRequest.findFirst({ where: { id: meta.plan_change_request_id, merchantId }, include: { targetPlan: true } });
    if (!request?.offerId) throw new ValidationError('Prepaid subscription offer not found');
    if (request.status === 'COMPLETED') return true;
    if (!['PENDING','CONTACTED'].includes(request.status)) throw new ConflictError('Subscription request resolved');
    const quote = planRequestQuote(request), merchant = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { subscriptionMarket: true } });
    if (merchant.subscriptionMarket === 'SA' || !planBelongsToMarket(request.targetPlan.code, resolveMarket(merchant.subscriptionMarket)) || object.amount_total !== toMinorUnits(quote.amount, quote.currency) || String(object.currency).toUpperCase() !== quote.currency) throw new ValidationError('Prepaid subscription quote mismatch');
    const attempt = await tx.onlineCheckoutAttempt.findUnique({ where: { provider_purpose_referenceId: { provider: 'stripe', purpose: 'SUBSCRIPTION', referenceId: request.id } } });
    if (!attempt || attempt.merchantId !== merchantId || attempt.providerIntentionId !== object.id || Number(attempt.amountMinor) !== object.amount_total || attempt.currency !== quote.currency) throw new ValidationError('Prepaid checkout reference mismatch');
    const existing = await tx.merchantSubscription.findUnique({ where: { merchantId } });
    if (existing?.externalSubscriptionId && existing.status !== 'CANCELLED') throw new ConflictError('Recurring subscription is already active');
    await redeemSubscriptionOffer(tx, request);
    const now = new Date(), start = existing?.billingProvider === 'stripe_prepaid' && existing.planId === request.targetPlanId && existing.status === 'ACTIVE' && existing.currentPeriodEndsAt && existing.currentPeriodEndsAt > now ? existing.currentPeriodEndsAt : now;
    const end = new Date(start), day = end.getUTCDate(); end.setUTCDate(1); end.setUTCMonth(end.getUTCMonth() + (quote.billingInterval === 'YEARLY' ? 12 : 1)); end.setUTCDate(Math.min(day, new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()));
    const previous = existing?.billingProvider === 'stripe_prepaid' && existing.currentPeriodEndsAt && existing.currentPeriodEndsAt > now ? await tx.merchantSubscriptionPayment.findFirst({ where: { merchantId, provider: 'stripe_prepaid', status: 'VERIFIED' }, orderBy: { createdAt: 'desc' } }) : null;
    const payment = await tx.merchantSubscriptionPayment.create({ data: { merchantId, targetPlanId: request.targetPlanId, planChangeRequestId: request.id, provider: 'stripe_prepaid', externalCheckoutId: String(object.id), externalPaymentId: String(object.payment_intent), transactionRef: String(object.id), amount: quote.amount, currency: quote.currency, status: 'VERIFIED', reviewedAt: now } });
    const values = { planId: request.targetPlanId, status: 'ACTIVE' as const, billingProvider: 'stripe_prepaid', billingInterval: quote.billingInterval, startsAt: now, currentPeriodStartsAt: now, currentPeriodEndsAt: end, priceOverride: quote.amount, currencyOverride: quote.currency, externalSubscriptionId: null, externalCustomerId: null, trialStartedAt: null, trialEndsAt: null, graceEndsAt: null, cancelledAt: null, cancelAtPeriodEnd: false };
    const subscription = await tx.merchantSubscription.upsert({ where: { merchantId }, update: values, create: { merchantId, ...values } });
    const previousPeriod = previous && existing ? { paymentId: previous.id, planId: existing.planId, billingInterval: existing.billingInterval, startsAt: existing.startsAt.toISOString(), periodStartsAt: existing.currentPeriodStartsAt?.toISOString() ?? existing.startsAt.toISOString(), periodEndsAt: existing.currentPeriodEndsAt!.toISOString(), price: Number(existing.priceOverride), currency: existing.currencyOverride } : null;
    await tx.merchantSubscriptionEvent.create({ data: { merchantId, subscriptionId: subscription.id, type: 'subscription.activated', source: 'stripe_prepaid', metadata: { paymentId: payment.id, prepaid: true, previousPeriod } } });
    await tx.merchantPlanChangeRequest.update({ where: { id: request.id }, data: { status: 'COMPLETED', requestKey: null, resolvedAt: now } });
    await tx.onlineCheckoutAttempt.update({ where: { id: attempt.id }, data: { status: 'SUCCEEDED', completedAt: now } });
    await evaluateMerchantReferralInTransaction(tx, merchantId, now, payment.id); await evaluateMarketerReferralInTransaction(tx, merchantId, now, payment.id);
    return true;
  });
}

export async function refundStripeOfferPayment(object: Record<string, unknown>, eventId: string) {
  const payment = await prisma.merchantSubscriptionPayment.findFirst({ where: { provider: 'stripe_prepaid', externalPaymentId: String(object.payment_intent) } });
  if (!payment) return false;
  if (object.amount !== toMinorUnits(Number(payment.amount), payment.currency) || object.amount_refunded !== object.amount || String(object.currency).toUpperCase() !== payment.currency) throw new ValidationError('Prepaid refund mismatch');
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${payment.merchantId} FOR UPDATE`;
    const changed = await tx.merchantSubscriptionPayment.updateMany({ where: { id: payment.id, status: 'VERIFIED' }, data: { status: 'REFUNDED' } });
    if (!changed.count) return;
    const latest = await tx.merchantSubscriptionEvent.findFirst({ where: { merchantId: payment.merchantId, source: 'stripe_prepaid', type: 'subscription.activated' }, orderBy: { occurredAt: 'desc' } });
    const metadata = latest?.metadata as Prisma.JsonObject | null, previous = metadata?.previousPeriod as Prisma.JsonObject | null;
    if (metadata?.paymentId === payment.id) {
      const priorPayment = typeof previous?.paymentId === 'string' ? await tx.merchantSubscriptionPayment.findFirst({ where: { id: previous.paymentId, merchantId: payment.merchantId, status: 'VERIFIED' } }) : null;
      if (priorPayment && previous && typeof previous.planId === 'string' && typeof previous.periodEndsAt === 'string' && new Date(previous.periodEndsAt) > new Date()) {
        await tx.merchantSubscription.updateMany({ where: { merchantId: payment.merchantId, billingProvider: 'stripe_prepaid' }, data: { planId: previous.planId, billingInterval: previous.billingInterval === 'YEARLY' ? 'YEARLY' : 'MONTHLY', startsAt: new Date(String(previous.startsAt)), currentPeriodStartsAt: new Date(String(previous.periodStartsAt)), currentPeriodEndsAt: new Date(previous.periodEndsAt), priceOverride: Number(previous.price), currencyOverride: String(previous.currency) } });
      } else await tx.merchantSubscription.updateMany({ where: { merchantId: payment.merchantId, billingProvider: 'stripe_prepaid' }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    }
    await tx.merchantSubscriptionEvent.create({ data: { merchantId: payment.merchantId, type: 'subscription.refunded', source: 'stripe_prepaid', metadata: { paymentId: payment.id, eventId } } });
  });
  return true;
}
