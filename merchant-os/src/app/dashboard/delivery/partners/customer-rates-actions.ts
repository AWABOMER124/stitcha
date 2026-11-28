'use server';
import { revalidatePath } from 'next/cache';
import { ZodError } from 'zod';
import { getAuthContext, requirePermission } from '@/lib/permissions';
import { handleError } from '@/lib/errors/handler';
import { saveCustomerRates } from '@/modules/delivery-partners/services/customer-delivery-pricing.service';

export async function saveCustomerRatesAction(partnerId: string, rates: unknown) {
  try {
    const context = await getAuthContext(); requirePermission(context, 'settings:update');
    await saveCustomerRates(context.merchantId, partnerId, rates);
    revalidatePath('/dashboard/delivery/partners');
    return { success: true as const };
  } catch (error) {
    return { success: false as const, error: error instanceof ZodError ? error.issues[0]?.message ?? 'راجع التسعيرات.' : handleError(error).error.message };
  }
}
