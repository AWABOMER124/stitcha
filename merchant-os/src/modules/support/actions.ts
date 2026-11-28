'use server';
import { revalidatePath } from 'next/cache';
import { ZodError } from 'zod';
import { AppError } from '@/lib/errors';
import { createSupportTicket, replyToSupport, changeSupportState, updateSupportContact } from './service';
async function perform(work: () => Promise<unknown>) {
  try { const data = await work();revalidatePath('/dashboard/support');revalidatePath('/admin/support');return { success: true as const, data }; }
  catch (e) { return { success: false as const, error: e instanceof ZodError ? e.issues[0]?.message || 'راجع بيانات الطلب.' : e instanceof AppError ? e.message : 'تعذر حفظ الطلب. حاول مجددًا.' }; }
}
export async function createSupportAction(input: unknown) { return perform(() => createSupportTicket(input)); }
export async function replySupportAction(input: unknown) { return perform(() => replyToSupport(input)); }
export async function replyPlatformSupportAction(input: unknown) { return perform(() => replyToSupport(input, true)); }
export async function changeSupportAction(input: unknown) { return perform(() => changeSupportState(input)); }
export async function changePlatformSupportAction(input: unknown) { return perform(() => changeSupportState(input, true)); }
export async function updateSupportContactAction(phone: unknown) { return perform(() => updateSupportContact(phone)); }
