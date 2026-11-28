import prisma from '@/lib/db/prisma';
import { PLATFORM_PERMISSIONS, requirePlatformPermission, hasPlatformPermission } from '@/lib/platform-permissions';
import { merchantSupportAccess } from './service';
import { states } from './policy';
import type { SupportRow, SupportDetail } from '@/components/support/workspace';

export async function supportWorkspaceData(query: { id?: string; status?: string; q?: string; request?: string; category?: string }, platform = false) {
  const merchant = platform ? null : await merchantSupportAccess();
  const agent = platform ? await requirePlatformPermission(PLATFORM_PERMISSIONS.SUPPORT_READ) : null;
  const scope = merchant ? { merchantId: merchant.merchantId } : {};
  const filter = query.status && query.status in states ? query.status : '';const search = (query.q || '').trim().slice(0, 120);
  const [tickets, selected, contact, request] = await Promise.all([
    prisma.supportTicket.findMany({ where: { ...scope, ...(filter ? { status: filter } : {}), ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}) }, orderBy: { updatedAt: 'desc' }, take: 100, include: { merchant: { select: { name: true } } } }),
    query.id ? prisma.supportTicket.findFirst({ where: { ...scope, id: query.id }, include: { merchant: { select: { name: true } }, messages: { where: platform ? {} : { isInternalNote: false }, orderBy: { createdAt: 'desc' }, take: 200 } } }) : null,
    prisma.platformSupportSettings.findUnique({ where: { id: 'GLOBAL' } }),
    merchant && query.request ? prisma.merchantPlanChangeRequest.findFirst({ where: { id: query.request, merchantId: merchant.merchantId }, select: { id: true } }) : null,
  ]);
  const row = (t: typeof tickets[number]): SupportRow => ({ id: t.id, ticketNumber: t.ticketNumber, title: t.title, kind: t.kind, category: t.category, status: t.status, updatedAt: t.updatedAt.toISOString(), ...(platform ? { merchantName: t.merchant.name } : {}) });
  const detail: SupportDetail | null = selected ? { ...row(selected), subscriptionRequestId: selected.subscriptionRequestId, assignedToId: selected.assignedToId,
    messages: [...selected.messages].reverse().map(m => ({ id: m.id, content: m.content, senderName: m.senderName, senderType: m.senderType, isInternalNote: m.isInternalNote, createdAt: m.createdAt.toISOString() })) } : null;
  return { tickets: tickets.map(row), selected: detail, phone: contact?.whatsappPhone || '', storeName: merchant?.storeName || 'فريق وصلة', admin: platform,
    canManage: agent ? hasPlatformPermission(agent.role, PLATFORM_PERMISSIONS.SUPPORT_MANAGE) : true,
    canSettings: agent ? hasPlatformPermission(agent.role, PLATFORM_PERMISSIONS.SETTINGS_MANAGE) : false,
    requestId: request?.id, category: query.category, filter, search };
}
