import { randomBytes } from 'node:crypto';
import prisma from '@/lib/db/prisma';
import { getAuthContext } from '@/lib/permissions';
import { ForbiddenError, NotFoundError, BusinessRuleError } from '@/lib/errors';
import { PLATFORM_PERMISSIONS, requirePlatformPermission } from '@/lib/platform-permissions';
import { enforceRateLimit } from '@/lib/security/rate-limit';
import { createSupportSchema, replySupportSchema, changeSupportSchema, supportPhoneSchema } from './policy';

export async function merchantSupportAccess() {
  const auth = await getAuthContext();
  const membership = await prisma.merchantUser.findUnique({ where: { userId_merchantId: { userId: auth.userId, merchantId: auth.merchantId } }, include: { user: { select: { name: true } }, merchant: { select: { name: true } } } });
  if (!membership?.isActive) throw new ForbiddenError('عضوية المتجر غير مفعلة.');
  return { ...auth, name: membership.user.name || 'فريق المتجر', storeName: membership.merchant.name };
}
export async function createSupportTicket(input: unknown) {
  const auth = await merchantSupportAccess();const data = createSupportSchema.parse(input);
  enforceRateLimit(`support:create:${auth.merchantId}`, 10, 3600000);
  return prisma.$transaction(async tx => {
    // Merchant lock also makes retries with the same submission key deterministic.
    await tx.$queryRaw`SELECT id FROM merchants WHERE id = ${auth.merchantId} FOR UPDATE`;
    const existing = await tx.supportTicket.findUnique({ where: { requestKey: data.requestKey } });
    if (existing) { if (existing.merchantId !== auth.merchantId || existing.createdById !== auth.userId) throw new ForbiddenError();return { id: existing.id }; }
    if (data.subscriptionRequestId && !await tx.merchantPlanChangeRequest.findFirst({ where: { id: data.subscriptionRequestId, merchantId: auth.merchantId }, select: { id: true } })) throw new NotFoundError('طلب الاشتراك');
    const ticket = await tx.supportTicket.create({ data: { merchantId: auth.merchantId, createdById: auth.userId, requestKey: data.requestKey,
      ticketNumber: `SUP-${randomBytes(6).toString('hex').toUpperCase()}`, kind: data.kind, category: data.category, title: data.title,
      subscriptionRequestId: data.subscriptionRequestId, messages: { create: { requestKey: data.requestKey, senderId: auth.userId, senderType: 'MERCHANT', senderName: auth.name, content: data.content } } } });
    await tx.platformNotificationLog.create({ data: { type: 'SYSTEM', channel: 'IN_APP', title: data.kind === 'COMPLAINT' ? 'شكوى جديدة من تاجر' : 'طلب دعم جديد', body: `${auth.storeName} · ${ticket.ticketNumber}`, metadata: { kind: 'SUPPORT_TICKET', supportTicketId: ticket.id } } });
    return { id: ticket.id };
  });
}
export async function replyToSupport(input: unknown, platform = false) {
  const data = replySupportSchema.parse(input);
  const merchant = platform ? null : await merchantSupportAccess();
  const agent = platform ? await requirePlatformPermission(PLATFORM_PERMISSIONS.SUPPORT_MANAGE) : null;
  if (!platform && data.internal) throw new ForbiddenError();
  const userId = merchant?.userId || agent!.id;enforceRateLimit(`support:reply:${userId}`, 30, 60000);
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM support_tickets WHERE id = ${data.ticketId} FOR UPDATE`;
    const ticket = await tx.supportTicket.findFirst({ where: { id: data.ticketId, ...(merchant ? { merchantId: merchant.merchantId } : {}) } });
    if (!ticket) throw new NotFoundError('طلب الدعم');
    const existing = await tx.supportMessage.findUnique({ where: { requestKey: data.requestKey } });
    if (existing) { if (existing.ticketId !== ticket.id || existing.senderId !== userId) throw new ForbiddenError();return; }
    if (['CLOSED', 'RESOLVED'].includes(ticket.status)) throw new BusinessRuleError('أعد فتح المحادثة قبل إرسال رسالة جديدة.');
    await tx.supportMessage.create({ data: { ticketId: ticket.id, requestKey: data.requestKey, senderId: userId, senderType: platform ? 'SUPPORT' : 'MERCHANT', senderName: platform ? 'فريق دعم وصلة' : merchant!.name, content: data.content, isInternalNote: data.internal } });
    await tx.supportTicket.update({ where: { id: ticket.id }, data: { ...(data.internal ? {} : { status: platform ? 'WAITING_MERCHANT' : 'WAITING_SUPPORT' }), ...(platform ? { assignedToId: ticket.assignedToId || userId } : {}), updatedAt: new Date() } });
    if (platform && !data.internal) await tx.notificationLog.create({ data: { merchantId: ticket.merchantId, type: 'SYSTEM', channel: 'IN_APP', recipient: ticket.merchantId, title: 'رد جديد من دعم وصلة', body: `وصل رد على ${ticket.ticketNumber}`, metadata: { kind: 'SUPPORT_TICKET', supportTicketId: ticket.id }, idempotencyKey: `support:reply:${data.requestKey}` } });
    if (!platform) await tx.platformNotificationLog.create({ data: { type: 'SYSTEM', channel: 'IN_APP', title: 'رد جديد من تاجر', body: ticket.ticketNumber, metadata: { kind: 'SUPPORT_TICKET', supportTicketId: ticket.id } } });
  });
}
export async function changeSupportState(input: unknown, platform = false) {
  const data = changeSupportSchema.parse(input);const merchant = platform ? null : await merchantSupportAccess();
  const agent = platform ? await requirePlatformPermission(PLATFORM_PERMISSIONS.SUPPORT_MANAGE) : null;
  if (!platform && !['CLOSE', 'REOPEN'].includes(data.operation)) throw new ForbiddenError();
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM support_tickets WHERE id = ${data.ticketId} FOR UPDATE`;
    const ticket = await tx.supportTicket.findFirst({ where: { id: data.ticketId, ...(merchant ? { merchantId: merchant.merchantId } : {}) } });
    if (!ticket) throw new NotFoundError('طلب الدعم');
    if (data.operation === 'REOPEN' && !['RESOLVED', 'CLOSED'].includes(ticket.status)) throw new BusinessRuleError('المحادثة مفتوحة بالفعل.');
    if (data.operation === 'CLOSE' && ticket.status === 'CLOSED' || data.operation === 'RESOLVE' && ticket.status === 'RESOLVED' || data.operation === 'ASSIGN' && ticket.assignedToId === agent?.id) return;
    const status = data.operation === 'REOPEN' ? 'WAITING_SUPPORT' : data.operation === 'CLOSE' ? 'CLOSED' : data.operation === 'RESOLVE' ? 'RESOLVED' : ticket.status;
    await tx.supportTicket.update({ where: { id: ticket.id }, data: { status, resolvedAt: ['RESOLVED', 'CLOSED'].includes(status) ? new Date() : null, ...(data.operation === 'ASSIGN' ? { assignedToId: agent!.id } : {}) } });
    await tx.supportMessage.create({ data: { ticketId: ticket.id, requestKey: randomBytes(24).toString('hex'), senderId: merchant?.userId || agent!.id, senderType: 'SYSTEM', senderName: platform ? 'فريق دعم وصلة' : merchant!.name,
      content: { REOPEN: 'أُعيد فتح المحادثة للمتابعة.', CLOSE: 'أُغلقت المحادثة. يمكنك إعادة فتحها إذا احتجت مساعدة أخرى.', RESOLVE: 'تم تحديد الطلب كمحلول. يمكنك إعادة فتحه إذا استمرت المشكلة.', ASSIGN: 'استلم أحد أعضاء فريق وصلة متابعة هذا الطلب.' }[data.operation] } });
  });
}
export async function updateSupportContact(phone: unknown) {
  await requirePlatformPermission(PLATFORM_PERMISSIONS.SETTINGS_MANAGE);const whatsappPhone = supportPhoneSchema.parse(phone);
  await prisma.platformSupportSettings.upsert({ where: { id: 'GLOBAL' }, create: { id: 'GLOBAL', whatsappPhone }, update: { whatsappPhone } });
}
