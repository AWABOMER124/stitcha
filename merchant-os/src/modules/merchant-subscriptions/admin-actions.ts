'use server';

import { revalidatePath } from 'next/cache';
import { handleActionError } from '@/lib/errors/handler';
import { PLATFORM_PERMISSIONS, requirePlatformPermission } from '@/lib/platform-permissions';
import type { ActionResult } from '@/lib/types';
import { updateAdminMerchantPlan, updateMerchantEntitlementOverrides } from './admin-plan.service';
import { PLAN_BOOLEAN_FIELDS, PLAN_LIMIT_FIELDS } from './plan-fields';
import { grantMerchantPlan, createSubscriptionOffer } from './admin-subscriptions.service';
import { getPublicOrigin } from '@/lib/public-origin';

export async function grantMerchantPlanAction(_previous: ActionResult<{ endsAt: string }> | undefined, form: FormData): Promise<ActionResult<{ endsAt: string }>> {
  try {
    const actor = await requirePlatformPermission(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_MANAGE);
    const merchantId = String(form.get('merchantId') ?? '');
    const data = await grantMerchantPlan({ merchantId, planId: form.get('planId'), days: form.get('days'), reason: form.get('reason'), clearOverrides: form.get('clearOverrides') === 'on' }, actor.id);
    revalidatePath(`/admin/merchants/${merchantId}`); revalidatePath('/dashboard', 'layout');
    return { success: true, data };
  } catch (error) { return handleActionError(error); }
}

export async function createSubscriptionOfferAction(_previous: ActionResult<{ url: string }> | undefined, form: FormData): Promise<ActionResult<{ url: string }>> {
  try {
    const actor = await requirePlatformPermission(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_MANAGE);
    const merchantId = String(form.get('merchantId') ?? '');
    const result = await createSubscriptionOffer({ merchantId, planId: form.get('planId'), amount: form.get('amount'), billingInterval: form.get('billingInterval'), validDays: form.get('validDays') }, actor.id);
    revalidatePath(`/admin/merchants/${merchantId}`);
    return { success: true, data: { url: (await getPublicOrigin()) + result.path } };
  } catch (error) { return handleActionError(error); }
}

export async function updateMerchantPlanAction(
  _previous: ActionResult<{ code: string }> | undefined,
  formData: FormData,
): Promise<ActionResult<{ code: string }>> {
  try {
    await requirePlatformPermission(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_MANAGE);
    const code = String(formData.get('code') ?? '');
    await updateAdminMerchantPlan({
      id: String(formData.get('id') ?? ''),
      name: String(formData.get('name') ?? ''),
      description: String(formData.get('description') ?? ''),
      monthlyPrice: Number(formData.get('monthlyPrice')),
      yearlyPrice: formData.get('yearlyPrice') === '' ? null : Number(formData.get('yearlyPrice')),
      currency: String(formData.get('currency') ?? ''),
      sortOrder: Number(formData.get('sortOrder')),
      isPublic: formData.get('isPublic') === 'on',
      isActive: formData.get('isActive') === 'on',
      limits: Object.fromEntries(PLAN_LIMIT_FIELDS.map((key) => [key, Number(formData.get(key))])),
      flags: Object.fromEntries(PLAN_BOOLEAN_FIELDS.map((key) => [key, formData.get(key) === 'on'])),
    });
    revalidatePath('/admin/plans');
    revalidatePath('/dashboard/subscription');
    revalidatePath('/dashboard', 'layout');
    revalidatePath('/');
    return { success: true, data: { code } };
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateMerchantEntitlementOverridesAction(
  _previous: ActionResult<{ merchantId: string }> | undefined,
  formData: FormData,
): Promise<ActionResult<{ merchantId: string }>> {
  try {
    await requirePlatformPermission(PLATFORM_PERMISSIONS.SUBSCRIPTIONS_MANAGE);
    const merchantId = String(formData.get('merchantId') ?? '');
    await updateMerchantEntitlementOverrides({
      merchantId,
      clear: formData.get('mode') === 'clear',
      limits: Object.fromEntries(PLAN_LIMIT_FIELDS.map((key) => [key, Number(formData.get(key))])),
      flags: Object.fromEntries(PLAN_BOOLEAN_FIELDS.map((key) => [key, formData.get(key) === 'on'])),
    });
    revalidatePath(`/admin/merchants/${merchantId}`);
    revalidatePath('/dashboard/subscription');
    revalidatePath('/dashboard', 'layout');
    return { success: true, data: { merchantId } };
  } catch (error) {
    return handleActionError(error);
  }
}
