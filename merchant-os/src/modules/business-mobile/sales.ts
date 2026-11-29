import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/db/prisma';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors';
import { salesAccess, saveQuote, changeQuoteState } from '@/modules/assisted-sales/service';
import { quoteInputSchema, quoteState, renderSalesMessage } from '@/modules/assisted-sales/policy';
import { getMerchantOnlinePaymentStatus } from '@/modules/paymob-payments/market-payments.service';
import { requireBusinessPermission, type BusinessContext } from './session';

export function salesAuth(context: BusinessContext, userId: string, write = false) {
 if (context.kind !== 'merchant' || !context.merchantId) throw new ForbiddenError('المبيعات الخاصة بالمتجر فقط.');
 requireBusinessPermission(context, write ? 'orders:create' : 'orders:read');
 return { userId, merchantId: context.merchantId, role: context.role, permissions: context.permissions };
}
export async function businessSalesOptions(context: BusinessContext, userId: string) {
 const auth = salesAuth(context, userId), access = await salesAccess(auth);
 const [merchant, gateway] = await Promise.all([
  prisma.merchant.findUniqueOrThrow({ where: { id: auth.merchantId }, select: { currency: true } }),
  getMerchantOnlinePaymentStatus(auth.merchantId),
 ]);
 return { currency: merchant.currency, enabled: access.settings.enabled, canCreate: access.owner || context.permissions.includes('orders:create'),
  canApprove: access.canApprove, discountLimit: access.discountLimit, gatewayReady: gateway.ready,
  expiryHours: access.settings.defaultExpiryHours, deliveryFee: access.settings.defaultDeliveryFee,
  allowCod: access.settings.allowCod, allowPickup: access.settings.allowPickup };
}
function pageQuery(url: URL) {
 const page = z.coerce.number().int().min(1).max(10000).parse(url.searchParams.get('page') ?? 1);
 const q = z.string().trim().max(100).parse(url.searchParams.get('q') ?? '');
 return { page, q, take: 20, skip: (page - 1) * 20 };
}
export async function businessSalesProducts(context: BusinessContext, userId: string, url: URL) {
 const auth = salesAuth(context, userId, true); await salesAccess(auth, true);
 const { page, q, take, skip } = pageQuery(url);
 const where = { merchantId: auth.merchantId, isActive: true, ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}) };
 const rows = await prisma.product.findMany({ where, select: { id: true, name: true, price: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: take + 1, skip });
 return { items: rows.slice(0, take).map(p => ({ ...p, price: Number(p.price) })), page, hasMore: rows.length > take };
}
async function scope(context: BusinessContext, userId: string) {
 const auth = salesAuth(context, userId), access = await salesAccess(auth);
 const where: Prisma.SalesQuoteWhereInput = { merchantId: auth.merchantId,
  ...(!access.canViewAll ? { OR: [{ createdById: userId }, ...(access.canApprove ? [{ status: 'PENDING_APPROVAL' }] : [])] } : {}) };
 return { auth, access, where };
}
const order = { select: { status: true, payment: { select: { status: true } } } } as const;
export async function businessSalesList(context: BusinessContext, userId: string, url: URL) {
 const { where } = await scope(context, userId), { page, q, take, skip } = pageQuery(url);
 const rows = await prisma.salesQuote.findMany({ where: { AND: [where, ...(q ? [{ OR: [{ customerName: { contains: q, mode: 'insensitive' as const } }, { customerPhone: { contains: q } }] }] : [])] },
  include: { order }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: take + 1, skip });
 return { items: rows.slice(0, take).map(r => ({ id: r.id, customerName: r.customerName, total: Number(r.total), currency: r.currency, state: quoteState(r) })), page, hasMore: rows.length > take };
}
export async function businessSalesDetail(context: BusinessContext, userId: string, id: string, origin: string) {
 const { where, access } = await scope(context, userId);
 const row = await prisma.salesQuote.findFirst({ where: { AND: [where, { id }] }, include: { order } });
 if (!row) throw new NotFoundError('العرض');
 const canWrite = context.role === 'MERCHANT_OWNER' || context.permissions.includes('orders:create');
 const state = quoteState(row), canManage = canWrite && !row.orderId && row.status !== 'CANCELLED' && (access.canViewAll || row.createdById === userId);
 const payable = state === 'OPEN' || row.paymentMethod === 'ONLINE' && ['CONVERTED', 'PAYMENT_FAILED'].includes(state);
 const link = payable && row.token ? `${origin}/pay/${row.token}` : null;
 return { id: row.id, version: row.version, customerName: row.customerName, customerPhone: row.customerPhone,
  items: row.items, deliveryFee: Number(row.deliveryFee), total: Number(row.total), currency: row.currency,
  paymentMethod: row.paymentMethod, deliveryMethod: row.deliveryMethod, notes: row.notes ?? '', state,
  expiryHours: Math.max(1, Math.min(720, Math.ceil((row.expiresAt.getTime() - Date.now()) / 3600000))), expiresAt: row.expiresAt,
  canEdit: canManage && access.settings.enabled, canCancel: canManage, canApprove: canWrite && !row.orderId && row.status === 'PENDING_APPROVAL' && access.canApprove && row.createdById !== userId,
  link, message: link ? renderSalesMessage(access.settings.whatsappTemplate, { customer: row.customerName, store: context.name, total: Number(row.total).toFixed(2), currency: row.currency, link }) : null };
}
const createSchema = z.object({ requestKey: z.string().regex(/^[a-f0-9]{32}$/), quote: quoteInputSchema }).strict();
export async function businessSalesCreate(context: BusinessContext, userId: string, input: unknown) {
 const auth = salesAuth(context, userId, true), parsed = createSchema.parse(input);
 const digest = (value: string) => createHash('sha256').update(value).digest('hex');
 return saveQuote(auth, parsed.quote, undefined, undefined, { id: 'mb' + digest(`${auth.merchantId}:${userId}:${parsed.requestKey}`).slice(0, 30), fingerprint: digest(JSON.stringify(parsed.quote)) });
}
export async function businessSalesUpdate(context: BusinessContext, userId: string, id: string, input: unknown) {
 const auth = salesAuth(context, userId, true);
 const body = z.object({ version: z.number().int().positive(), quote: quoteInputSchema }).strict().parse(input);
 return saveQuote(auth, body.quote, id, body.version);
}
export async function businessSalesDecision(context: BusinessContext, userId: string, id: string, input: unknown) {
 const auth = salesAuth(context, userId, true);
 const body = z.object({ version: z.number().int().positive(), decision: z.enum(['APPROVE', 'CANCEL']) }).strict().parse(input);
 if (!id) throw new ValidationError('اختر العرض.');
 await changeQuoteState(auth, id, body.version, body.decision);
 return { updated: true };
}
