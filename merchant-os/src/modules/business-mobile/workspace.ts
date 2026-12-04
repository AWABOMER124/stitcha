import { z } from 'zod';
import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/db/prisma';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/errors';
import { requireBusinessPermission, type BusinessContext } from './session';
import * as products from '@/modules/products/services/products.service';
import * as categories from '@/modules/categories/services/categories.service';
import * as customers from '@/modules/customers/services/customers.service';
import * as finance from '@/modules/finance/services/finance.service';
import { createProductSchema, updateProductSchema } from '@/modules/products/schemas/products.schemas';
import { createCategorySchema, updateCategorySchema } from '@/modules/categories/schemas/categories.schemas';
import { createCustomerSchema, updateCustomerSchema } from '@/modules/customers/schemas/customers.schemas';
import { normalizeStorefrontTheme } from '@/lib/storefront-theme';
import { normalizeProductImage } from '@/services/product-images/product-image-input';
import { storeProductImage } from '@/services/product-images/product-image.service';
import { getPublicOrigin } from '@/lib/public-origin';

export function workspaceMerchant(context: BusinessContext, permission: string, wholeStore = false) {
  if (context.kind !== 'merchant' || !context.merchantId) throw new ForbiddenError('هذا المسار خاص بالمتجر.');
  requireBusinessPermission(context, permission);
  if (wholeStore && context.branchId) throw new ForbiddenError('هذه البيانات تحتاج صلاحية المتجر كاملة.');
  return context.merchantId;
}
function pagination(url: URL) {
  const page = z.coerce.number().int().min(1).max(10000).parse(url.searchParams.get('page') ?? 1);
  const search = z.string().trim().max(100).parse(url.searchParams.get('q') ?? '');
  return { page, search, limit: 20, skip: (page - 1) * 20 };
}
function list(result: { data: unknown[]; pagination: { page: number; totalPages: number } }) {
  return { items: result.data, page: result.pagination.page, hasMore: result.pagination.page < result.pagination.totalPages };
}
async function ownCategory(merchantId: string, id: string) {
  if (!await prisma.category.findFirst({ where: { id, merchantId }, select: { id: true } })) throw new ValidationError('التصنيف غير متاح لهذا المتجر.');
}
const profileSchema = z.object({
  name: z.string().trim().min(2).max(100), description: z.string().max(1000), phone: z.string().max(32), address: z.string().max(500),
}).strict();
const storefrontSchema = z.object({
  welcomeText: z.string().max(500), isOpen: z.boolean(), deliveryEnabled: z.boolean(), pickupEnabled: z.boolean(),
  minimumOrderAmount: z.number().finite().min(0).max(999999),
  primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i), accentColor: z.string().regex(/^#[0-9a-f]{6}$/i),
}).strict();
export async function workspaceRead(context: BusinessContext, path: string, url: URL): Promise<unknown | undefined> {
  const item = /^(products|categories|customers)\/([a-zA-Z0-9_-]{1,64})$/.exec(path);
  if (path === 'products') {
    const merchantId = workspaceMerchant(context, 'products:read');
    return list(await products.getProducts(merchantId, { ...pagination(url), sortBy: 'createdAt', sortOrder: 'desc' }));
  }
  if (item?.[1] === 'products') return products.getProduct(workspaceMerchant(context, 'products:read'), item[2]);
  if (path === 'categories') return { items: await categories.getCategories(workspaceMerchant(context, 'categories:read'), true), hasMore: false };
  if (path === 'customers') {
    const merchantId = workspaceMerchant(context, 'customers:read', true);
    return list(await customers.getCustomers(merchantId, { ...pagination(url), sortBy: 'createdAt', sortOrder: 'desc' }));
  }
  if (item?.[1] === 'customers') return customers.getCustomer(workspaceMerchant(context, 'customers:read', true), item[2]);
  if (path === 'inventory') {
    const merchantId = workspaceMerchant(context, 'inventory:read'), { page, search, skip, limit } = pagination(url);
    const where = { merchantId, ...(context.branchId ? { branchId: context.branchId } : {}), ...(search ? { product: { name: { contains: search, mode: 'insensitive' as const } } } : {}) };
    const [items, count] = await Promise.all([prisma.inventoryItem.findMany({ where, include: { product: { select: { name: true, images: true } } }, skip, take: limit, orderBy: { updatedAt: 'desc' } }), prisma.inventoryItem.count({ where })]);
    return { items, page, hasMore: page * limit < count };
  }
  if (path === 'finance' || path === 'finance/transactions' || path === 'finance/settlements') {
    const merchantId = workspaceMerchant(context, 'reports:view', true);
    if (path === 'finance') return finance.getMerchantFinanceOverview(merchantId);
    const filters = pagination(url);
    return list(await (path.endsWith('transactions') ? finance.getMerchantTransactions(merchantId, filters) : finance.getMerchantSettlements(merchantId, filters)));
  }
  if (path === 'storefront' || path === 'settings') {
    const merchantId = workspaceMerchant(context, 'settings:read', true);
    const m = await prisma.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { name: true, description: true, phone: true, address: true, slug: true, logo: true, currency: true, storefrontSettings: { select: { theme: true, welcomeText: true, isOpen: true, pickupEnabled: true, deliveryEnabled: true, minimumOrderAmount: true } } } });
    const settings = m.storefrontSettings;
    const theme = normalizeStorefrontTheme(settings?.theme, m.name);
    return { name: m.name, description: m.description ?? '', phone: m.phone ?? '', address: m.address ?? '', logo: m.logo, currency: m.currency,
      storeUrl: `${await getPublicOrigin()}/store/${encodeURIComponent(m.slug)}`, welcomeText: settings?.welcomeText ?? '', isOpen: settings?.isOpen ?? true,
      deliveryEnabled: settings?.deliveryEnabled ?? true, pickupEnabled: settings?.pickupEnabled ?? true, minimumOrderAmount: String(settings?.minimumOrderAmount ?? 0), primaryColor: theme.primaryColor, accentColor: theme.accentColor };
  }
  return undefined;
}
export async function workspaceWrite(context: BusinessContext, userId: string, path: string, raw: unknown): Promise<unknown | undefined> {
  const item = /^(products|categories|customers)\/([a-zA-Z0-9_-]{1,64})$/.exec(path);
  if (path === 'products' || item?.[1] === 'products') {
    const merchantId = workspaceMerchant(context, item ? 'products:update' : 'products:create');
    const data = item ? updateProductSchema.strict().parse(raw) : createProductSchema.strict().parse(raw);
    if (data.categoryId) await ownCategory(merchantId, data.categoryId);
    return item ? products.updateProduct(merchantId, item[2], data) : products.createProduct(merchantId, createProductSchema.parse(data));
  }
  if (path === 'categories' || item?.[1] === 'categories') {
    const merchantId = workspaceMerchant(context, item ? 'categories:update' : 'categories:create');
    const data = item ? updateCategorySchema.strict().parse(raw) : createCategorySchema.strict().parse(raw);
    if (data.parentId) await ownCategory(merchantId, data.parentId);
    return item ? categories.updateCategory(merchantId, item[2], data) : categories.createCategory(merchantId, createCategorySchema.parse(data));
  }
  if (path === 'customers' || item?.[1] === 'customers') {
    const merchantId = workspaceMerchant(context, item ? 'customers:update' : 'customers:create', true);
    return item ? customers.updateCustomer(merchantId, item[2], updateCustomerSchema.strict().parse(raw)) : customers.createCustomer(merchantId, createCustomerSchema.strict().parse(raw));
  }
  if (path === 'inventory/adjust') {
    const merchantId = workspaceMerchant(context, 'inventory:adjust');
    const data = z.object({ productId: z.string().cuid(), quantity: z.number().int().min(-1000000).max(1000000), reason: z.string().trim().min(2).max(200), requestKey: z.string().regex(/^[a-f0-9]{32}$/), trackInventory: z.boolean().optional(), lowStockThreshold: z.number().int().min(0).max(1000000).optional() }).strict().parse(raw);
    if (data.trackInventory !== undefined || data.lowStockThreshold !== undefined) requireBusinessPermission(context, 'inventory:update');
    const movementId = 'mb' + createHash('sha256').update(`${merchantId}:${userId}:${data.requestKey}`).digest('hex').slice(0, 30);
    const fingerprint = createHash('sha256').update(JSON.stringify(data)).digest('hex');
    return prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM inventory_items WHERE "merchantId"=${merchantId} AND "productId"=${data.productId} FOR UPDATE`;
      const current = await tx.inventoryItem.findFirst({ where: { merchantId, productId: data.productId, ...(context.branchId ? { branchId: context.branchId } : {}) } });
      if (!current) throw new NotFoundError('Inventory', 'المخزون غير موجود.');
      const previous = await tx.stockMovement.findUnique({ where: { id: movementId } });
      if (previous) {
        if (previous.inventoryItemId !== current.id || previous.reference !== fingerprint) throw new ValidationError('راجع المخزون قبل إنشاء تعديل آخر.');
        return current;
      }
      const next = current.quantity + data.quantity;
      if (next < current.reservedQuantity || next < 0) throw new ValidationError('لا يمكن خفض المخزون عن الكمية المحجوزة.');
      const updated = await tx.inventoryItem.update({ where: { id: current.id }, data: { quantity: next, ...(data.trackInventory === undefined ? {} : { trackInventory: data.trackInventory }), ...(data.lowStockThreshold === undefined ? {} : { lowStockThreshold: data.lowStockThreshold }) } });
      await tx.stockMovement.create({ data: { id: movementId, inventoryItemId: current.id, type: 'ADJUSTMENT', quantity: data.quantity, previousQuantity: current.quantity, newQuantity: next, reason: data.reason, reference: fingerprint, createdById: userId } });
      return updated;
    });
  }
  if (path === 'settings') {
    const merchantId = workspaceMerchant(context, 'settings:update', true), data = profileSchema.parse(raw);
    return prisma.merchant.update({ where: { id: merchantId }, data, select: { id: true } });
  }
  if (path === 'storefront') {
    const merchantId = workspaceMerchant(context, 'settings:update', true), data = storefrontSchema.parse(raw);
    return prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM merchants WHERE id=${merchantId} FOR UPDATE`;
      const merchant = await tx.merchant.findUniqueOrThrow({ where: { id: merchantId }, select: { name: true, storefrontSettings: { select: { theme: true } } } });
      const old = merchant.storefrontSettings?.theme;
      const theme = normalizeStorefrontTheme({ ...(old && typeof old === 'object' && !Array.isArray(old) ? old : {}), primaryColor: data.primaryColor, accentColor: data.accentColor }, merchant.name) as unknown as Prisma.InputJsonValue;
      const { primaryColor: _p, accentColor: _a, ...settings } = data; void _p; void _a;
      await tx.storefrontSettings.upsert({ where: { merchantId }, create: { merchantId, ...settings, theme }, update: { ...settings, theme } });
      return { saved: true };
    });
  }
  return undefined;
}
export async function workspaceImage(context: BusinessContext, request: Request) {
  const merchantId = workspaceMerchant(context, 'products:read');
  if (!context.permissions.includes('products:create') && !context.permissions.includes('products:update') && context.role !== 'MERCHANT_OWNER') throw new ForbiddenError('لا تملك صلاحية هذا الإجراء.');
  const reader = request.body?.getReader(); if (!reader) throw new ValidationError('الصورة مطلوبة.');
  const parts: Uint8Array[] = []; let size = 0;
  while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 6 * 1024 * 1024) { await reader.cancel(); throw new ValidationError('الصورة كبيرة جدًا.'); } parts.push(part.value); }
  const bounded = new Request(request.url, { method: 'POST', headers: { 'content-type': request.headers.get('content-type') ?? '' }, body: Buffer.concat(parts) });
  const file = (await bounded.formData()).get('image');
  if (!(file instanceof File)) throw new ValidationError('الصورة مطلوبة.');
  return { url: await storeProductImage(merchantId, await normalizeProductImage(file)) };
}
