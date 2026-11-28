import { describe, it, expect } from 'vitest';
import { supportWhatsApp, supportPhoneSchema, createSupportSchema } from './policy';
import { hasPlatformPermission, PLATFORM_PERMISSIONS } from '@/lib/platform-permissions';
describe('support contact and access boundaries', () => {
  it('prepares the approved WhatsApp number and an encoded contextual message', () => {
    const url = new URL(supportWhatsApp('+249915970000', 'متجر & اختبار', 'SUP-123')!);
    expect(url.origin + url.pathname).toBe('https://wa.me/249915970000');expect(url.searchParams.get('text')).toContain('SUP-123');expect(url.searchParams.get('text')).toContain('متجر & اختبار');
  });
  it('rejects local, empty and executable contact values', () => {
    for (const phone of ['', '0915970000', 'javascript:alert(1)', '+000000000']) { expect(supportPhoneSchema.safeParse(phone).success).toBe(false);expect(supportWhatsApp(phone, 'x')).toBeNull(); }
  });
  it('requires meaningful text and a safe subscription reference', () => {
    expect(createSupportSchema.safeParse({ title: 'x', content: '', requestKey: 'x', kind: 'SUPPORT', category: 'PAYMENT', subscriptionRequestId: '../../other' }).success).toBe(false);
  });
  it('lets a support agent manage tickets without granting billing, settings or merchant administration', () => {
    expect(hasPlatformPermission('PLATFORM_SUPPORT', PLATFORM_PERMISSIONS.SUPPORT_MANAGE)).toBe(true);
    for (const permission of [PLATFORM_PERMISSIONS.PAYMENTS_REVIEW, PLATFORM_PERMISSIONS.SETTINGS_MANAGE, PLATFORM_PERMISSIONS.MERCHANTS_MANAGE]) expect(hasPlatformPermission('PLATFORM_SUPPORT', permission)).toBe(false);
    expect(hasPlatformPermission('MERCHANT_OWNER', PLATFORM_PERMISSIONS.SUPPORT_READ)).toBe(false);
  });
});
