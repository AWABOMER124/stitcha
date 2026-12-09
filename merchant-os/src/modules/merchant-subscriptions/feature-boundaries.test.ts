import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BusinessRuleError } from '@/lib/errors';
const m = vi.hoisted(() => ({ check: vi.fn(), loyalty: vi.fn(), update: vi.fn(), leaderboard: vi.fn(), summary: vi.fn(), customers: vi.fn() }));
vi.mock('./merchant-subscriptions.service', () => ({ requireMerchantEntitlement: m.check }));
vi.mock('@/modules/crm/repositories/crm.repository', () => ({ getLoyaltyConfig: m.loyalty, upsertLoyaltyConfig: m.update, getLoyaltyLeaderboard: m.leaderboard, findAllCustomers: m.customers }));
vi.mock('@/modules/reports/repositories/reports.repository', () => ({ getSalesSummary: m.summary, getDailyRevenue: vi.fn(), getOrdersByStatus: vi.fn(), getHourlyOrders: vi.fn(), getTopProducts: vi.fn(), getTopCustomers: vi.fn(), getBranchStats: vi.fn(), getFinancialSummary: vi.fn() }));
import { getFullReport } from '@/modules/reports/services/reports.service';
import { getLoyaltyConfig, getLoyaltyLeaderboard, getAllCustomers } from '@/modules/crm/services/crm.service';
beforeEach(() => { vi.clearAllMocks(); });
describe('administrator feature controls reach service boundaries', () => {
  it('blocks advanced report reads before running database queries when disabled', async () => {
    m.check.mockRejectedValue(new BusinessRuleError('Disabled'));
    await expect(getFullReport('synthetic', 'month')).rejects.toThrow('Disabled'); expect(m.summary).not.toHaveBeenCalled();
    expect(m.check).toHaveBeenCalledWith('synthetic','advancedAnalytics',expect.any(String));
  });
  it('enforces loyalty entitlement without blocking the basic customer directory', async () => {
    m.check.mockRejectedValue(new BusinessRuleError('Disabled'));
    await expect(getLoyaltyConfig('synthetic')).rejects.toThrow('Disabled');
    await expect(getLoyaltyLeaderboard('synthetic')).rejects.toThrow('Disabled');
    expect(m.loyalty).not.toHaveBeenCalled(); expect(m.leaderboard).not.toHaveBeenCalled();
    m.customers.mockResolvedValue([]); await expect(getAllCustomers('synthetic')).resolves.toEqual([]);
  });
  it('allows existing services as soon as the entitlement is enabled', async () => {
    m.check.mockResolvedValue({}); m.loyalty.mockResolvedValue({ isActive: true });
    await expect(getLoyaltyConfig('synthetic')).resolves.toEqual({ isActive: true }); expect(m.loyalty).toHaveBeenCalledExactlyOnceWith('synthetic');
  });
});
