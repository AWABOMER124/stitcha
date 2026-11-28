import { expect, it } from 'vitest';
import { activeSalesTrial, hasOnlineSalesTrial } from './sales-trial';
it('expires an operator trial without extending ordinary overrides or free-tier access', () => {
  const now = new Date('2026-11-28T12:00:00Z');
  expect(activeSalesTrial({ assistedSales: true }, now)).toBeNull();
  expect(activeSalesTrial({ salesTrial: { expiresAt: '2026-11-27', assistedSales: true } }, now)).toBeNull();
  expect(activeSalesTrial({ salesTrial: { expiresAt: '2026-12-05', assistedSales: true, maxStaffUsers: 2, onlinePayments: true } }, now)).toMatchObject({ assistedSales: true, maxStaffUsers: 2, onlinePayments: true });
  expect(hasOnlineSalesTrial({ entitlements: { assistedSales: true }, onlinePaymentTrialEndsAt: new Date('2026-11-27') }, now)).toBe(false);
  expect(hasOnlineSalesTrial({ entitlements: { assistedSales: true } }, now)).toBe(false);
});
