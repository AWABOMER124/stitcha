import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import prisma from '@/lib/db/prisma';
import { businessLogin, businessRefresh, businessLogout, requireBusinessContext, requireBusinessSession, tokenHash } from './session';
import { businessOrder, businessOrders, businessMerchants, businessOverview } from './queries';
if (!process.env.DATABASE_URL?.includes('/wasla_comms_test')) throw new Error('Isolated database required');
const suffix = randomUUID(), password = 'SyntheticBusinessOnly-20261129!';
let owner: string, staff: string, platform: string, disabled: string, merchant: string, other: string, branch: string, order: string, foreignOrder: string, staffOrder: string, membership: string;
const request = (access: string, context = 'merchant:' + merchant) => new Request('https://example.test/api/business/me', { headers: { Authorization: 'Bearer ' + access, 'X-Wasla-Context': context } });
beforeAll(async () => {
 const passwordHash = await hash(password, 4);
 const m = await prisma.merchant.create({ data: { name: 'Synthetic business one', slug: 'mobile-one-' + suffix, businessType: 'RETAIL', status: 'ACTIVE' } }); merchant = m.id;
 const n = await prisma.merchant.create({ data: { name: 'Synthetic business two', slug: 'mobile-two-' + suffix, businessType: 'RETAIL', status: 'ACTIVE' } }); other = n.id;
 const b = await prisma.branch.create({ data: { merchantId: merchant, name: 'Scoped branch' } }); branch = b.id;
 const role = await prisma.role.create({ data: { merchantId: merchant, name: 'Explicitly empty mobile role' } });
 for (const [label, roleName] of [['owner', 'MERCHANT_OWNER'], ['staff', 'CASHIER'], ['platform', 'PLATFORM_SUPPORT'], ['disabled', 'PLATFORM_SUPPORT']] as const) {
  const user = await prisma.user.create({ data: { email: label + '-' + suffix + '@example.test', passwordHash, role: roleName, name: label, platformAccessEnabled: label === 'platform' } });
  if (label === 'owner') { owner = user.id; await prisma.merchantUser.createMany({ data: [merchant, other].map(merchantId => ({ userId: user.id, merchantId, role: 'MERCHANT_OWNER', isOwner: true })) }); }
  if (label === 'staff') { staff = user.id; const member = await prisma.merchantUser.create({ data: { userId: user.id, merchantId: merchant, role: 'CASHIER', roleId: role.id, branchId: branch } }); membership = member.id; }
  if (label === 'platform') platform = user.id;
  if (label === 'disabled') disabled = user.id;
 }
 for (const [key, merchantId, branchId] of [['own', merchant, null], ['foreign', other, null], ['branch', merchant, branch]] as const) {
  const customer = await prisma.customer.upsert({ where: { merchantId_phone: { merchantId, phone: '+966500000001' } }, create: { merchantId, name: key, phone: '+966500000001' }, update: {} });
  const row = await prisma.order.create({ data: { merchantId, branchId, customerId: customer.id, orderNumber: '1' + String(Date.now()) + randomUUID().replaceAll('-', '').slice(0, 6), customerName: key, customerPhone: '+966500000001', deliveryMethod: 'PICKUP', subtotal: 100, total: 100 } });
  if (key === 'own') order = row.id; if (key === 'foreign') foreignOrder = row.id; if (key === 'branch') staffOrder = row.id;
 }
}, 30000);
async function login(userId = owner) { const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } }); return businessLogin(user.email, password); }
describe('Business mobile sessions and isolation', () => {
 it('uses existing accounts, stores only hashes and returns both active merchant contexts', async () => {
  const result = await login(); expect(result.contexts.filter(c => c.kind === 'merchant')).toHaveLength(2);
  const stored = await prisma.businessMobileSession.findUniqueOrThrow({ where: { accessHash: tokenHash(result.accessToken) } });
  expect(stored.accessHash).not.toContain(result.accessToken); expect(stored.refreshHash).toBe(tokenHash(result.refreshToken));
  expect((await requireBusinessSession(request(result.accessToken))).user.id).toBe(owner);
 });
 it('rejects wrong credentials and disabled platform accounts', async () => {
  await expect(businessLogin('missing@example.test', password)).rejects.toThrow('بيانات الدخول');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: owner } }); await expect(businessLogin(user.email, 'wrong')).rejects.toThrow('بيانات الدخول');
  await expect(login(disabled)).rejects.toThrow();
 });
 it('enforces merchant selection and denies order IDs in another context', async () => {
  const result = await login(); await expect(requireBusinessContext(request(result.accessToken, 'merchant:unrelated'))).rejects.toThrow();
  const { context } = await requireBusinessContext(request(result.accessToken));
  expect((await businessOrder(context, order)).id).toBe(order); await expect(businessOrder(context, foreignOrder)).rejects.toThrow();
  const list = await businessOrders(context, new URL('https://example.test?page=1')); expect(list.items.some(i => i.id === foreignOrder)).toBe(false);
 });
 it('preserves an explicitly empty staff role and reloads changed permissions', async () => {
  const result = await login(staff); const first = await requireBusinessContext(request(result.accessToken)); expect(first.context.permissions).toEqual([]);
  await expect(businessOrders(first.context, new URL('https://example.test'))).rejects.toThrow();
  await prisma.merchantUser.update({ where: { id: membership }, data: { roleId: null } });
  const second = await requireBusinessContext(request(result.accessToken)); expect(second.context.permissions).toContain('orders:read');
  expect((await businessOrder(second.context, staffOrder)).id).toBe(staffOrder); await expect(businessOrder(second.context, order)).rejects.toThrow();
 });
 it('does not let a merchant use platform APIs or expose finance in platform overview', async () => {
  const merchantSession = await login(), a = await requireBusinessContext(request(merchantSession.accessToken)); await expect(businessMerchants(a.context, new URL('https://example.test'))).rejects.toThrow();
  const platformSession = await login(platform), p = await requireBusinessContext(request(platformSession.accessToken, 'platform'));
  expect((await businessMerchants(p.context, new URL('https://example.test'))).items).toBeDefined();
  expect((await businessOverview(p.context)).cards.every(c => !c.label.includes('مالي'))).toBe(true);
  await expect(businessOrders(p.context, new URL('https://example.test'))).rejects.toThrow();
 });
 it('rotates both tokens and revokes the family when an old refresh token is replayed', async () => {
  const first = await login(), next = await businessRefresh(first.refreshToken);
  await expect(requireBusinessSession(request(first.accessToken))).rejects.toThrow(); expect((await requireBusinessSession(request(next.accessToken))).user.id).toBe(owner);
  await expect(businessRefresh(first.refreshToken)).rejects.toThrow(); await expect(requireBusinessSession(request(next.accessToken))).rejects.toThrow();
 });
 it('revokes access immediately on logout or password-version change', async () => {
  const a = await login(); await businessLogout(a.refreshToken); await expect(requireBusinessSession(request(a.accessToken))).rejects.toThrow();
  const b = await login(); await prisma.user.update({ where: { id: owner }, data: { authVersion: { increment: 1 } } }); await expect(requireBusinessSession(request(b.accessToken))).rejects.toThrow(); await expect(businessRefresh(b.refreshToken)).rejects.toThrow();
 });
 it('removes access immediately when membership is disabled', async () => {
  const result = await login(staff); await prisma.merchantUser.update({ where: { id: membership }, data: { isActive: false } });
  await expect(requireBusinessContext(request(result.accessToken))).rejects.toThrow();
 });
 it('enforces token expiry and rejects a forged token', async () => {
  const a = await login(); await prisma.businessMobileSession.update({ where: { accessHash: tokenHash(a.accessToken) }, data: { accessExpiresAt: new Date(0), refreshExpiresAt: new Date(0) } });
  await expect(requireBusinessSession(request(a.accessToken))).rejects.toThrow(); await expect(businessRefresh(a.refreshToken)).rejects.toThrow();
  await expect(requireBusinessSession(request(a.accessToken.slice(0, -1) + '!'))).rejects.toThrow();
 });
});
