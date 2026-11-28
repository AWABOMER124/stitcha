import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import prisma from '@/lib/db/prisma';
import { createSupportTicket, replyToSupport, changeSupportState } from './service';
import { supportWorkspaceData } from './queries';
if (!process.env.DATABASE_URL?.includes('/wasla_comms_test')) throw Error('Requires an isolated support test database');
const actor = vi.hoisted(() => ({ userId: '', merchantId: '', role: 'MERCHANT_OWNER', permissions: [] as string[], agentRole: 'PLATFORM_SUPPORT' }));
vi.mock('@/lib/permissions', () => ({ getAuthContext: async () => ({ userId: actor.userId, merchantId: actor.merchantId, role: actor.role, permissions: actor.permissions }) }));
vi.mock('@/lib/platform-permissions', async original => {
  const real = await original<typeof import('@/lib/platform-permissions')>();return { ...real, requirePlatformPermission: async (permission: Parameters<typeof real.requirePlatformPermission>[0]) => {
    if (!real.hasPlatformPermission(actor.agentRole as 'PLATFORM_SUPPORT', permission)) throw Error('Forbidden');return { id: 'synthetic-platform-support', role: actor.agentRole as 'PLATFORM_SUPPORT' };
  } };
});
const suffix = randomUUID();let first: { id: string; userId: string }, second: typeof first;
beforeAll(async () => {
  async function fixture(n: string) { const merchant = await prisma.merchant.create({ data: { name: `Synthetic support ${n}`, slug: `support-${n}-${suffix}`, businessType: 'RETAIL', status: 'ACTIVE' } });const user = await prisma.user.create({ data: { email: `support-${n}-${suffix}@example.test`, name: 'تاجر تجربة', role: 'MERCHANT_OWNER', merchantUsers: { create: { merchantId: merchant.id, role: 'MERCHANT_OWNER', isOwner: true } } } });return { id: merchant.id, userId: user.id }; }
  first = await fixture('one');second = await fixture('two');
});
afterAll(async () => {
  for (const f of [first, second]) if (f) {
    const tickets = await prisma.supportTicket.findMany({ where: { merchantId: f.id }, select: { id: true } });
    if (tickets.length) await prisma.platformNotificationLog.deleteMany({ where: { OR: tickets.map(t => ({ metadata: { path: ['supportTicketId'], equals: t.id } })) } });
    await prisma.merchant.delete({ where: { id: f.id } });await prisma.user.delete({ where: { id: f.userId } });
  }
});
function as(f: typeof first) { actor.merchantId = f.id;actor.userId = f.userId; }
function body() { return { requestKey: randomUUID(), kind: 'SUPPORT', category: 'SUBSCRIPTION', title: 'مساعدة في تفعيل الاشتراك', content: 'اختبار محفوظ لفتح طلب دعم ومتابعة رد فريق وصلة.' }; }
describe('merchant-to-platform support workflow', () => {
  it('creates one conversation for duplicate submissions and isolates merchants', async () => {
    as(first);const input = body();const [a, b] = await Promise.all([createSupportTicket(input), createSupportTicket(input)]);expect(a.id).toBe(b.id);
    expect(await prisma.supportMessage.count({ where: { ticketId: a.id } })).toBe(1);
    as(second);expect((await supportWorkspaceData({ id: a.id })).selected).toBeNull();await expect(replyToSupport({ ticketId: a.id, requestKey: randomUUID(), content: 'Cross-tenant write' })).rejects.toThrow();
    await expect(changeSupportState({ ticketId: a.id, operation: 'CLOSE' })).rejects.toThrow();
  });
  it('keeps notes internal, notifies a public reply once, closes and reopens the same ticket', async () => {
    as(first);const ticket = await createSupportTicket(body());
    const note = { ticketId: ticket.id, requestKey: randomUUID(), content: 'ملاحظة خاصة بفريق الدعم', internal: true };
    await replyToSupport(note, true);expect((await supportWorkspaceData({ id: ticket.id })).selected?.messages.some(m => m.content === note.content)).toBe(false);
    const reply = { ticketId: ticket.id, requestKey: randomUUID(), content: 'رد فريق وصلة الظاهر للتاجر' };
    await replyToSupport(reply, true);await replyToSupport(reply, true);
    expect(await prisma.notificationLog.count({ where: { idempotencyKey: `support:reply:${reply.requestKey}` } })).toBe(1);
    expect((await supportWorkspaceData({ id: ticket.id })).selected).toMatchObject({ status: 'WAITING_MERCHANT' });
    await expect(replyToSupport(note)).rejects.toThrow();await expect(changeSupportState({ ticketId: ticket.id, operation: 'RESOLVE' })).rejects.toThrow();
    await changeSupportState({ ticketId: ticket.id, operation: 'RESOLVE' }, true);await expect(replyToSupport({ ...reply, requestKey: randomUUID() })).rejects.toThrow('أعد فتح');
    await changeSupportState({ ticketId: ticket.id, operation: 'REOPEN' });await replyToSupport({ ...reply, requestKey: randomUUID(), content: 'ما زالت المشكلة قائمة' });
    expect((await supportWorkspaceData({ id: ticket.id })).selected).toMatchObject({ status: 'WAITING_SUPPORT' });
  });
  it('rejects a forged subscription context and a revoked membership', async () => {
    as(first);await expect(createSupportTicket({ ...body(), subscriptionRequestId: 'cm00000000000000000000001' })).rejects.toThrow();
    await prisma.merchantUser.update({ where: { userId_merchantId: { userId: first.userId, merchantId: first.id } }, data: { isActive: false } });
    await expect(supportWorkspaceData({})).rejects.toThrow('عضوية');
  });
});
