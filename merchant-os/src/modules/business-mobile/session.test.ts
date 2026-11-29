import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db/prisma', () => ({ default: {} }));
import { readBusinessJson, requireBusinessPermission } from './session';
import { GET } from '@/app/api/business/[...path]/route';
afterEach(() => vi.unstubAllEnvs());
describe('business mobile HTTP boundary', () => {
 it('rejects oversized bodies even without a content-length header', async () => {
  const request = new Request('https://example.test/api/business/auth/login', { method: 'POST', body: JSON.stringify({ password: 'x'.repeat(9000) }) });
  await expect(readBusinessJson(request)).rejects.toThrow('كبير');
 });
 it('does not grant owner bypass to a platform context', () => {
  expect(() => requireBusinessPermission({ id: 'platform', kind: 'platform', role: 'MERCHANT_OWNER', name: 'spoof', merchantId: null, branchId: null, permissions: [] }, 'platform:finance:read')).toThrow();
 });
 it('stays disabled by default and never accepts a customer/browser cookie as business authentication', async () => {
  vi.stubEnv('BUSINESS_MOBILE_ENABLED', 'false');
  expect((await GET(new Request('https://example.test/api/business/me'))).status).toBe(503);
  vi.stubEnv('BUSINESS_MOBILE_ENABLED', 'true');
  const response = await GET(new Request('https://example.test/api/business/me', { headers: { Cookie: 'authjs.session-token=customer-session' } }));
  expect(response.status).toBe(401); expect(response.headers.get('cache-control')).toBe('no-store');
 });
});
