/** Operator-only, dated trial stored in subscription overrides; never affects billing. */
export function activeSalesTrial(overrides: unknown, now = new Date()) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides) || !('salesTrial' in overrides)) return null;
  const trial = overrides.salesTrial;
  if (!trial || typeof trial !== 'object' || Array.isArray(trial)) return null;
  const value = trial as Record<string, unknown>;
  if (typeof value.expiresAt !== 'string' || !Number.isFinite(Date.parse(value.expiresAt)) || new Date(value.expiresAt) <= now || value.assistedSales !== true) return null;
  return { expiresAt: value.expiresAt, assistedSales: true, onlinePayments: value.onlinePayments === true,
    maxStaffUsers: typeof value.maxStaffUsers === 'number' && Number.isInteger(value.maxStaffUsers) && value.maxStaffUsers >= 1 && value.maxStaffUsers <= 20 ? value.maxStaffUsers : undefined };
}

export function hasOnlineSalesTrial(plan: { onlinePaymentTrialEndsAt?: Date | null; entitlements?: { assistedSales?: boolean } }, now = new Date()) {
  return plan.entitlements?.assistedSales === true && Boolean(plan.onlinePaymentTrialEndsAt && new Date(plan.onlinePaymentTrialEndsAt) > now);
}
