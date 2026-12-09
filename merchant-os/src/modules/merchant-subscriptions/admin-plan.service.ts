import { Prisma } from '@prisma/client';
import { z } from 'zod';
import prisma from '@/lib/db/prisma';
import { parseEntitlements } from './entitlements';
import { PLAN_BOOLEAN_FIELDS, PLAN_LIMIT_FIELDS } from './plan-fields';
import { activeSalesTrial } from './sales-trial';

const updatePlanSchema = z.object({
  // Launch plans use stable, human-readable IDs such as
  // `merchant_plan_free`; they intentionally are not generated CUIDs.
  id: z.string().trim().min(1).max(191),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500),
  monthlyPrice: z.coerce.number().min(0).max(1_000_000),
  yearlyPrice: z.coerce.number().min(0).max(12_000_000).nullable(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  sortOrder: z.coerce.number().int().min(0).max(10_000),
  isPublic: z.boolean(),
  isActive: z.boolean(),
  limits: z.record(z.string(), z.coerce.number().int().min(-1).max(1_000_000)),
  flags: z.record(z.string(), z.boolean()),
});

const updateMerchantOverridesSchema = z.object({
  merchantId: z.string().cuid(),
  clear: z.boolean().default(false),
  limits: z.record(z.string(), z.coerce.number().int().min(-1).max(1_000_000)),
  flags: z.record(z.string(), z.boolean()),
});

export type AdminPlanUpdate = z.infer<typeof updatePlanSchema>;

export async function listAdminMerchantPlans() {
  const plans = await prisma.merchantPlan.findMany({ orderBy: [{ sortOrder: 'asc' }, { monthlyPrice: 'asc' }] });
  return plans.map((plan) => ({
    id: plan.id,
    code: plan.code,
    name: plan.name,
    description: plan.description ?? '',
    monthlyPrice: Number(plan.monthlyPrice),
    yearlyPrice: plan.yearlyPrice === null ? null : Number(plan.yearlyPrice),
    currency: plan.currency,
    sortOrder: plan.sortOrder,
    isPublic: plan.code.startsWith('SA_') ? plan.isMarketPublic : plan.isPublic,
    isActive: plan.isActive,
    entitlements: parseEntitlements(plan.entitlements),
  }));
}

export async function updateAdminMerchantPlan(input: AdminPlanUpdate) {
  const parsed = updatePlanSchema.parse(input);
  const current = await prisma.merchantPlan.findUniqueOrThrow({ where: { id: parsed.id }, select: { entitlements: true, code: true } });
  const existing = typeof current.entitlements === 'object' && current.entitlements !== null && !Array.isArray(current.entitlements)
    ? current.entitlements as Prisma.JsonObject
    : {};
  const entitlements: Prisma.JsonObject = { ...existing };
  for (const key of PLAN_LIMIT_FIELDS) entitlements[key] = parsed.limits[key] ?? 0;
  for (const key of PLAN_BOOLEAN_FIELDS) entitlements[key] = parsed.flags[key] ?? false;

  return prisma.merchantPlan.update({
    where: { id: parsed.id },
    data: {
      name: parsed.name,
      description: parsed.description || null,
      monthlyPrice: parsed.monthlyPrice,
      yearlyPrice: parsed.yearlyPrice,
      currency: parsed.currency,
      sortOrder: parsed.sortOrder,
      isPublic: current.code?.startsWith('SA_') ? false : parsed.isPublic,
      ...(current.code?.startsWith('SA_') ? { isMarketPublic: parsed.isPublic } : {}),
      isActive: parsed.isActive,
      entitlements,
    },
  });
}

export async function updateMerchantEntitlementOverrides(input: z.infer<typeof updateMerchantOverridesSchema>) {
  const parsed = updateMerchantOverridesSchema.parse(input);
  const subscription = await prisma.merchantSubscription.findUniqueOrThrow({
    where: { merchantId: parsed.merchantId },
    select: { entitlementOverrides: true, plan: { select: { entitlements: true } } },
  });
  if (parsed.clear) {
    return prisma.merchantSubscription.update({
      where: { merchantId: parsed.merchantId },
      data: { entitlementOverrides: Prisma.DbNull },
    });
  }

  const current = typeof subscription.entitlementOverrides === 'object'
    && subscription.entitlementOverrides !== null
    && !Array.isArray(subscription.entitlementOverrides)
    ? subscription.entitlementOverrides as Prisma.JsonObject
    : {};
  const overrides: Prisma.JsonObject = { ...current };
  const base = parseEntitlements(subscription.plan?.entitlements);
  const trial = activeSalesTrial(current);
  if (trial) { base.assistedSales = true; if (trial.maxStaffUsers) base.maxStaffUsers = trial.maxStaffUsers; }
  // Persist deliberate exceptions, not a frozen copy of the old plan. This
  // allows a later upgrade to supply all the newly included plan features.
  for (const key of PLAN_LIMIT_FIELDS) {
    const value = parsed.limits[key] ?? base[key];
    if (value === base[key]) delete overrides[key]; else overrides[key] = value;
  }
  for (const key of PLAN_BOOLEAN_FIELDS) {
    const value = parsed.flags[key] ?? base[key];
    if (value === base[key]) delete overrides[key]; else overrides[key] = value;
  }

  return prisma.merchantSubscription.update({
    where: { merchantId: parsed.merchantId },
    data: { entitlementOverrides: Object.keys(overrides).length ? overrides : Prisma.DbNull },
  });
}
