import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError } from '@/lib/errors';
const m = vi.hoisted(() => ({ permission: vi.fn(), grant: vi.fn(), offer: vi.fn() }));
vi.mock('@/lib/platform-permissions', () => ({ PLATFORM_PERMISSIONS: { SUBSCRIPTIONS_MANAGE: 'platform:subscriptions:manage' }, requirePlatformPermission: m.permission }));
vi.mock('./admin-subscriptions.service', () => ({ grantMerchantPlan: m.grant, createSubscriptionOffer: m.offer }));
vi.mock('./admin-plan.service', () => ({ updateAdminMerchantPlan: vi.fn(), updateMerchantEntitlementOverrides: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/public-origin', () => ({ getPublicOrigin: vi.fn().mockResolvedValue('https://wassla-sd.shop') }));
import { grantMerchantPlanAction, createSubscriptionOfferAction } from './admin-actions';
beforeEach(() => { vi.clearAllMocks(); });
describe('subscription administration authorization', () => {
  it.each([grantMerchantPlanAction, createSubscriptionOfferAction])('rejects a merchant/support caller before modifying subscriptions', async action => {
    m.permission.mockRejectedValue(new ForbiddenError('Permission denied'));
    expect((await action(undefined, new FormData())).success).toBe(false);
    expect(m.grant).not.toHaveBeenCalled(); expect(m.offer).not.toHaveBeenCalled();
  });
  it('uses the authenticated administrator identity rather than any submitted actor', async () => {
    m.permission.mockResolvedValue({ id: 'trusted-admin' }); m.grant.mockResolvedValue({ endsAt: '2027-01-01' });
    const form = new FormData(); form.set('merchantId','merchant'); form.set('actorId','forged-actor');
    await grantMerchantPlanAction(undefined, form);
    expect(m.grant).toHaveBeenCalledWith(expect.anything(), 'trusted-admin');
  });
});
