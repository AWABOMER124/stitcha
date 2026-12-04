import { Prisma, OrderStatus } from '@prisma/client';
import prisma from '@/lib/db/prisma';
import { NotFoundError, ForbiddenError, ValidationError } from '@/lib/errors';
import { requireBusinessPermission, type BusinessContext } from './session';
export function merchantOrdersScope(context: BusinessContext): Prisma.OrderWhereInput {
 if (context.kind !== 'merchant' || !context.merchantId) throw new ForbiddenError('هذا المسار خاص بالمتجر.');
 requireBusinessPermission(context, 'orders:read');
 return { merchantId: context.merchantId, ...(context.branchId ? { branchId: context.branchId } : {}) };
}
function paging(url: URL) { const page = Number(url.searchParams.get('page') ?? 1); if (!Number.isInteger(page) || page < 1 || page > 10000) throw new ValidationError('رقم صفحة غير صالح.'); return { page, take: 20, skip: (page - 1) * 20 }; }
export async function businessOverview(context: BusinessContext) {
 if (context.kind === 'platform') {
  requireBusinessPermission(context, 'platform:dashboard');
  const [merchants, tickets] = await Promise.all([
   context.permissions.includes('platform:merchants:read') ? prisma.merchant.count({ where: { isActive: true } }) : null,
   context.permissions.includes('platform:support:read') ? prisma.supportTicket.count({ where: { status: { notIn: ['CLOSED', 'RESOLVED'] } } }) : null,
  ]);
  return { cards: [...(merchants === null ? [] : [{ label: 'المتاجر', value: merchants }]), ...(tickets === null ? [] : [{ label: 'طلبات الدعم المفتوحة', value: tickets }])] };
 }
 if (context.role !== 'MERCHANT_OWNER' && !context.permissions.includes('orders:read')) return { cards: [] };
 const where = merchantOrdersScope(context);
 const [orders, fresh, preparing, completed] = await Promise.all([prisma.order.count({ where }), prisma.order.count({ where: { ...where, status: 'NEW' } }), prisma.order.count({ where: { ...where, status: { in: ['ACCEPTED', 'PREPARING', 'READY'] } } }), prisma.order.count({ where: { ...where, status: 'DELIVERED' } })]);
 const recent = await businessOrders(context, new URL('https://example.test?page=1'));
 return { cards: [{ label: 'الطلبات', value: orders }, { label: 'طلبات جديدة', value: fresh }, { label: 'تحت التجهيز', value: preparing }, { label: 'طلبات مكتملة', value: completed }], recentOrders: recent.items.slice(0, 5) };
}
const summary = { id: true, orderNumber: true, status: true, total: true, merchant: { select: { currency: true } }, createdAt: true, customerName: true } as const;
export async function businessOrders(context: BusinessContext, url: URL) {
 const scope = merchantOrdersScope(context), { page, take, skip } = paging(url), q = (url.searchParams.get('q') ?? '').trim();
 if (q.length > 100) throw new ValidationError('عبارة البحث طويلة جدًا.');
 const status = url.searchParams.get('status');
 if (status && !Object.values(OrderStatus).includes(status as OrderStatus)) throw new ValidationError('حالة غير صالحة.');
 const where = { ...scope, ...(status ? { status: status as OrderStatus } : {}), ...(q ? { OR: [{ orderNumber: { contains: q } }, { customerName: { contains: q, mode: 'insensitive' as const } }] } : {}) };
 const [items, count] = await Promise.all([prisma.order.findMany({ where, select: summary, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take }), prisma.order.count({ where })]);
 return { items: items.map(({ merchant, ...i }) => ({ ...i, currency: merchant.currency, total: i.total.toString() })), page, hasMore: page * take < count };
}
export async function businessOrder(context: BusinessContext, id: string) {
 const row = await prisma.order.findFirst({ where: { ...merchantOrdersScope(context), id }, select: { ...summary, customerPhone: true, customerAddress: true, notes: true, items: { select: { id: true, productSnapshot: true, quantity: true, total: true } }, payment: { select: { method: true, status: true } } } });
 if (!row) throw new NotFoundError('Order', 'الطلب غير موجود.');
 const { merchant, ...detail } = row;
 return { ...detail, currency: merchant.currency, total: row.total.toString(), items: row.items.map(i => ({ id: i.id, name: (i.productSnapshot as { name?: string } | null)?.name ?? 'صنف', quantity: i.quantity, total: i.total.toString() })) };
}
export async function businessMerchants(context: BusinessContext, url: URL) {
 if (context.kind !== 'platform') throw new ForbiddenError('هذا المسار خاص بفريق وصلة.');
 requireBusinessPermission(context, 'platform:merchants:read');
 const { page, skip, take } = paging(url), q = (url.searchParams.get('q') ?? '').trim();
 if (q.length > 100) throw new ValidationError('عبارة البحث طويلة جدًا.');
 const where = q ? { name: { contains: q, mode: 'insensitive' as const } } : {};
 const [items, count] = await Promise.all([prisma.merchant.findMany({ where, select: { id: true, name: true, status: true, businessType: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take, skip }), prisma.merchant.count({ where })]);
 return { items, page, hasMore: page * take < count };
}
