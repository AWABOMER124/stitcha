import { beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/db/prisma';
import { createSubscriptionOffer, openSubscriptionOffer, getSubscriptionOffer, grantMerchantPlan } from './admin-subscriptions.service';
import { getMerchantPlanSnapshot, requireMerchantEntitlement } from './merchant-subscriptions.service';
import { updateMerchantEntitlementOverrides } from './admin-plan.service';
import { FREE_ENTITLEMENTS } from './entitlements';
import { PLAN_BOOLEAN_FIELDS, PLAN_LIMIT_FIELDS } from './plan-fields';
import { submitManualSubscriptionPayment, reviewSubscriptionPayment } from '@/modules/subscription-payments/subscription-payments.service';
import { retrySubscriptionCheckout, getSubscriptionCheckoutStatus } from '@/modules/subscription-payments/checkout-status.service';
import { completeStripeOfferCheckout, refundStripeOfferPayment } from './offer-payments.service';

if (!process.env.DATABASE_URL?.includes('/wasla_comms_test')) throw new Error('Isolated database required');
vi.mock('@/services/storage', () => ({ privateStorageService: { upload: vi.fn().mockResolvedValue('synthetic-offer-proof'), delete: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('@/modules/merchant-referrals/merchant-referrals.service', () => ({ evaluateMerchantReferralInTransaction: vi.fn() }));
vi.mock('@/modules/marketer-referrals/marketer-referrals.service', () => ({ evaluateMarketerReferralInTransaction: vi.fn() }));
vi.mock('@/modules/platform-notifications/services/platform-notifications.service', () => ({ sendNotification: vi.fn().mockResolvedValue(undefined) }));
const suffix = randomUUID().slice(0, 8); let seq = 0, actorId: string;
beforeAll(async () => { actorId = (await prisma.user.create({ data: { name: 'Synthetic offer admin', email: `offer-admin-${suffix}@example.invalid`, passwordHash: 'unused', role: 'PLATFORM_OWNER', platformAccessEnabled: true } })).id; });
async function merchant(market = 'SA') {
  const m = await prisma.merchant.create({ data: { name: 'Synthetic offer merchant', slug: `offer-${suffix}-${++seq}`, businessType: 'RETAIL', subscriptionMarket: market, currency: market === 'SA' ? 'SAR' : 'SDG' } });
  const free = await prisma.merchantPlan.findUniqueOrThrow({ where: { code: 'FREE' } });
  await prisma.merchantSubscription.create({ data: { merchantId: m.id, planId: free.id } });
  return m;
}
async function special(market = 'SA', amount = 37.5) {
  const m = await merchant(market), plan = await prisma.merchantPlan.findUniqueOrThrow({ where: { code: market === 'SA' ? 'SA_BUSINESS' : 'PRO' } });
  const created = await createSubscriptionOffer({ merchantId: m.id, planId: plan.id, amount, billingInterval: 'MONTHLY', validDays: 7 }, actorId);
  const token = created.path.split('/').at(-1)!;
  return { m, plan, token, offer: await getSubscriptionOffer(m.id, token) };
}
describe('admin grants, feature access and one-use subscription offers', () => {
  it('grants only the selected merchant a time-limited plan without creating a payment', async () => {
    const a = await merchant(), b = await merchant(), plan = await prisma.merchantPlan.findUniqueOrThrow({ where: { code: 'SA_BUSINESS' } });
    expect((await getMerchantPlanSnapshot(a.id)).currency).toBe('SAR');
    await grantMerchantPlan({ merchantId: a.id, planId: plan.id, days: 10, reason: 'Synthetic launch grant' }, actorId);
    expect((await getMerchantPlanSnapshot(a.id)).code).toBe('SA_BUSINESS');
    await expect(requireMerchantEntitlement(a.id, 'assistedSales')).resolves.toBeDefined();
    expect((await getMerchantPlanSnapshot(b.id)).code).toBe('FREE');
    expect(await prisma.merchantSubscriptionPayment.count({ where: { merchantId: a.id } })).toBe(0);
    expect((await getMerchantPlanSnapshot(a.id, new Date(Date.now() + 11 * 86400_000))).code).toBe('FREE');
    await expect(grantMerchantPlan({ merchantId: a.id, planId: (await prisma.merchantPlan.findUniqueOrThrow({ where: { code: 'PRO' } })).id, days: 10, reason: 'Wrong market' }, actorId)).rejects.toThrow();
  });
  it('enforces admin feature overrides in service authorization and restores plan defaults on reset', async () => {
    const m = await merchant(); await expect(requireMerchantEntitlement(m.id, 'assistedSales')).rejects.toThrow();
    await prisma.merchantSubscription.update({ where: { merchantId: m.id }, data: { entitlementOverrides: { salesTrial: { assistedSales: true, onlinePayments: true, maxStaffUsers: 2, expiresAt: new Date(Date.now() + 86400_000).toISOString() } } } });
    const limits = Object.fromEntries(PLAN_LIMIT_FIELDS.map(k => [k, k === 'maxStaffUsers' ? 6 : FREE_ENTITLEMENTS[k]]));
    const flags = Object.fromEntries(PLAN_BOOLEAN_FIELDS.map(k => [k, k === 'assistedSales']));
    await updateMerchantEntitlementOverrides({ merchantId: m.id, clear: false, limits, flags });
    expect((await requireMerchantEntitlement(m.id, 'assistedSales')).entitlements.maxStaffUsers).toBe(6);
    await updateMerchantEntitlementOverrides({ merchantId: m.id, clear: false, limits, flags: { ...flags, assistedSales: false } });
    await expect(requireMerchantEntitlement(m.id, 'assistedSales')).rejects.toThrow();
    await updateMerchantEntitlementOverrides({ merchantId: m.id, clear: true, limits, flags });
    await expect(requireMerchantEntitlement(m.id, 'assistedSales')).rejects.toThrow();
  });
  it('hashes tokens, binds links to one merchant and snapshots a custom price without changing the catalog', async () => {
    const f = await special(), other = await merchant();
    expect(f.offer.tokenHash).not.toContain(f.token); expect(f.offer.currency).toBe('SAR');
    expect(await prisma.merchantPlanChangeRequest.count({ where: { offerId: f.offer.id } })).toBe(0);
    await expect(openSubscriptionOffer(other.id, f.token)).rejects.toThrow('not found');
    const [a,b] = await Promise.all([openSubscriptionOffer(f.m.id, f.token), openSubscriptionOffer(f.m.id, f.token)]);
    expect(a.id).toBe(b.id); expect(Number(a.quotedAmount)).toBe(37.5);
    expect(Number((await prisma.merchantPlan.findUniqueOrThrow({ where: { id: f.plan.id } })).monthlyPrice)).toBe(Number(f.plan.monthlyPrice));
  });
  it('preserves the special price through a retry, then redeems once on verified manual payment', async () => {
    const f = await special(); const original = await openSubscriptionOffer(f.m.id, f.token);
    await prisma.onlineCheckoutAttempt.create({ data: { provider: 'paymob', merchantId: f.m.id, purpose: 'SUBSCRIPTION', referenceId: original.id, amountMinor: 3750, currency: 'SAR', mode: 'LIVE', status: 'FAILED', integrationIds: [1], expiresAt: new Date() } });
    const request = await retrySubscriptionCheckout(f.m.id, original.id); expect(request.id).not.toBe(original.id); expect(Number(request.quotedAmount)).toBe(37.5);
    const account = await prisma.platformPaymentAccount.create({ data: { label: 'Synthetic offer account', accountName: 'Synthetic', accountNumber: `offer-${suffix}-${++seq}`, channel: 'OTHER', currency: 'SAR', monthlyAmount: 0 } });
    const payment = await submitManualSubscriptionPayment(f.m.id, { planChangeRequestId: request.id, paymentAccountId: account.id, transactionRef: `offer-${suffix}-${++seq}` }, { buffer: Buffer.from('synthetic'), filename: 'test.jpg', mimeType: 'image/jpeg', sha256: `offer-${suffix}-${++seq}` });
    expect((await getSubscriptionOffer(f.m.id, f.token)).redeemedAt).toBeNull();
    const results = await Promise.allSettled([reviewSubscriptionPayment(payment.id, actorId, 'VERIFY'), reviewSubscriptionPayment(payment.id, actorId, 'VERIFY')]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect((await getSubscriptionOffer(f.m.id, f.token)).redeemedAt).not.toBeNull();
    await expect(openSubscriptionOffer(f.m.id, f.token)).rejects.toThrow();
    const current = await getMerchantPlanSnapshot(f.m.id); expect(current.code).toBe('SA_BUSINESS');
    expect((await getMerchantPlanSnapshot(f.m.id, new Date(Date.now() + 40 * 86400_000))).code).toBe('FREE');
  });
  it('rejects expired links and fractional prices', async () => {
    const f = await special(), draft = await openSubscriptionOffer(f.m.id, f.token);
    await prisma.merchantSubscriptionOffer.update({ where: { id: f.offer.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    await expect(openSubscriptionOffer(f.m.id, f.token)).rejects.toThrow();
    expect(await getSubscriptionCheckoutStatus(f.m.id, draft.id)).toMatchObject({ state: 'NOT_COMPLETED', canRetry: false, canCancel: true, canChangeMethod: false });
    await expect(createSubscriptionOffer({ merchantId: f.m.id, planId: f.plan.id, amount: 1.001, billingInterval: 'MONTHLY', validDays: 7 }, actorId)).rejects.toThrow();
  });
  it('activates and refunds one prepaid Stripe period without creating a recurring subscription', async () => {
    const f = await special('SD', 4.25), request = await openSubscriptionOffer(f.m.id, f.token);
    const cs = `cs_synthetic_offer_${suffix}_${++seq}`, pi = `pi_synthetic_offer_${suffix}_${seq}`;
    await prisma.onlineCheckoutAttempt.create({ data: { provider: 'stripe', merchantId: f.m.id, purpose: 'SUBSCRIPTION', referenceId: request.id, amountMinor: 425, currency: 'USD', mode: 'LIVE', status: 'READY', providerIntentionId: cs, integrationIds: [], expiresAt: new Date(Date.now() + 3600000) } });
    const paid = { id: cs, payment_intent: pi, payment_status: 'paid', amount_total: 425, currency: 'usd', metadata: { merchant_id: f.m.id, plan_change_request_id: request.id } };
    await expect(completeStripeOfferCheckout({ ...paid, amount_total: 1 })).rejects.toThrow('mismatch');
    await completeStripeOfferCheckout(paid); await completeStripeOfferCheckout(paid);
    const subscription = await prisma.merchantSubscription.findUniqueOrThrow({ where: { merchantId: f.m.id } });
    expect(subscription.billingProvider).toBe('stripe_prepaid'); expect(subscription.externalSubscriptionId).toBeNull();
    expect(await prisma.merchantSubscriptionPayment.count({ where: { merchantId: f.m.id } })).toBe(1);
    const refund = { payment_intent: pi, amount: 425, amount_refunded: 425, currency: 'usd' };
    await refundStripeOfferPayment(refund, `refund-${suffix}`); await refundStripeOfferPayment(refund, `refund-${suffix}`);
    expect((await getMerchantPlanSnapshot(f.m.id)).code).toBe('FREE');
    expect((await getSubscriptionOffer(f.m.id, f.token)).redeemedAt).not.toBeNull();
  });
});
