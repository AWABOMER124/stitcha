import { z } from 'zod';
export const categories = { SUBSCRIPTION: 'الباقات والاشتراك', PAYMENT: 'المدفوعات والتحويلات', TECHNICAL: 'مشكلة تقنية', ORDERS: 'الطلبات والتوصيل', OTHER: 'استفسار آخر' };
export const states = { WAITING_SUPPORT: 'بانتظار رد فريق وصلة', WAITING_MERCHANT: 'بانتظار رد التاجر', RESOLVED: 'تم الحل', CLOSED: 'مغلق' };
export const createSupportSchema = z.object({
  requestKey: z.uuid(), kind: z.enum(['SUPPORT', 'COMPLAINT']), category: z.enum(['SUBSCRIPTION', 'PAYMENT', 'TECHNICAL', 'ORDERS', 'OTHER']),
  title: z.string().trim().min(5, 'اكتب عنوانًا واضحًا من 5 أحرف على الأقل').max(120),
  content: z.string().trim().min(10, 'اشرح طلبك في 10 أحرف على الأقل').max(5000),
  subscriptionRequestId: z.string().cuid().optional(),
});
export const replySupportSchema = z.object({ ticketId: z.string().cuid(), requestKey: z.uuid(), content: z.string().trim().min(1).max(5000), internal: z.boolean().default(false) });
export const changeSupportSchema = z.object({ ticketId: z.string().cuid(), operation: z.enum(['RESOLVE', 'CLOSE', 'REOPEN', 'ASSIGN']) });
export const supportPhoneSchema = z.string().trim().transform(v => v.replace(/[\s()-]/g, '')).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'أدخل رقم واتساب مع رمز الدولة، مثل +249915970000'));
export function supportWhatsApp(phone: string, merchant: string, ticket?: string) {
  const parsed = supportPhoneSchema.safeParse(phone);if (!parsed.success) return null;
  return `https://wa.me/${parsed.data.slice(1)}?text=${encodeURIComponent(`مرحبًا فريق وصلة، أنا من متجر ${merchant}.${ticket ? ` أحتاج متابعة طلب الدعم ${ticket}.` : ' أحتاج مساعدة من خدمة العملاء.'}`)}`;
}
