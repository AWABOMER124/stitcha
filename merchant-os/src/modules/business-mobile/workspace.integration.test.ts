import { beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/db/prisma';
import { workspaceRead, workspaceWrite, workspaceMerchant } from './workspace';
import type { BusinessContext } from './session';
vi.mock('@/lib/public-origin', () => ({ getPublicOrigin: async () => 'https://example.test' }));
if (!process.env.DATABASE_URL?.includes('/wasla_comms_test')) throw new Error('Isolated database required');
const suffix = randomUUID();
let owner: BusinessContext, foreign: BusinessContext, staff: BusinessContext, branch: BusinessContext, userId: string, categoryId: string, productId: string;
const url = new URL('https://example.test/api/business/products');
beforeAll(async () => {
  const a = await prisma.merchant.create({ data: { name: 'Workspace one', slug: 'workspace-one-' + suffix, businessType: 'RETAIL', status: 'ACTIVE' } });
  const b = await prisma.merchant.create({ data: { name: 'Workspace two', slug: 'workspace-two-' + suffix, businessType: 'RETAIL', status: 'ACTIVE' } });
  userId = (await prisma.user.create({ data: { email: 'workspace-' + suffix + '@example.test', name: 'Synthetic workspace owner', role: 'MERCHANT_OWNER' } })).id;
  owner = { id: 'merchant:' + a.id, kind: 'merchant', merchantId: a.id, branchId: null, role: 'MERCHANT_OWNER', name: a.name, permissions: [] };
  foreign = { ...owner, id: 'merchant:' + b.id, merchantId: b.id };
  staff = { ...owner, role: 'CASHIER' };
  branch = { ...owner, branchId: (await prisma.branch.create({ data: { merchantId: a.id, name: 'Restricted branch' } })).id };
  categoryId = (await prisma.category.create({ data: { merchantId: a.id, name: 'Category', slug: 'workspace-category' } })).id;
  productId = (await prisma.product.create({ data: { merchantId: a.id, categoryId, name: 'Synthetic product', slug: 'workspace-product', price: 25, inventoryItem: { create: { merchantId: a.id, quantity: 10, reservedQuantity: 3 } } } })).id;
});
describe('Native merchant workspace isolation and writes', () => {
  it('never grants merchant routes to platform identities, empty staff or branch-wide finance', async () => {
    expect(() => workspaceMerchant({ ...owner, kind: 'platform' }, 'products:read')).toThrow();
    await expect(workspaceRead(staff, 'products', url)).rejects.toThrow();
    await expect(workspaceRead(branch, 'finance', url)).rejects.toThrow();
    await expect(workspaceRead(branch, 'customers', url)).rejects.toThrow();
    await expect(workspaceWrite(staff, userId, 'settings', {})).rejects.toThrow();
  });
  it('lists only current-merchant catalog and rejects foreign product and category IDs', async () => {
    const result = await workspaceRead(owner, 'products', url) as { items: { id: string }[] };
    expect(result.items.some(p => p.id === productId)).toBe(true);
    await expect(workspaceRead(foreign, 'products/' + productId, url)).rejects.toThrow();
    await expect(workspaceWrite(foreign, userId, 'products', { name: 'Foreign category attempt', categoryId, price: 50 })).rejects.toThrow();
  });
  it('creates and updates a product with normal plan limits and category validation', async () => {
    const created = await workspaceWrite(owner, userId, 'products', { name: 'Native created', categoryId, price: 42, images: [] }) as { id: string };
    await workspaceWrite(owner, userId, 'products/' + created.id, { price: 39, isActive: false });
    const p = await prisma.product.findUniqueOrThrow({ where: { id: created.id } });
    expect(Number(p.price)).toBe(39); expect(p.isActive).toBe(false);
    expect(await prisma.inventoryItem.count({ where: { productId: p.id } })).toBe(1);
  });
  it('records stock adjustments atomically and never consumes reserved stock', async () => {
    await workspaceWrite(owner, userId, 'inventory/adjust', { productId, quantity: -2, reason: 'Synthetic count correction', requestKey: '1'.repeat(32) });
    await Promise.all([1, 2].map(() => workspaceWrite(owner, userId, 'inventory/adjust', { productId, quantity: -2, reason: 'Synthetic count correction', requestKey: '1'.repeat(32) })));
    expect((await prisma.inventoryItem.findUniqueOrThrow({ where: { productId } })).quantity).toBe(8);
    await expect(workspaceWrite(owner, userId, 'inventory/adjust', { productId, quantity: -6, reason: 'Would consume reserved units', requestKey: '2'.repeat(32) })).rejects.toThrow();
    await expect(workspaceWrite(foreign, userId, 'inventory/adjust', { productId, quantity: 1, reason: 'Foreign stock attempt', requestKey: '3'.repeat(32) })).rejects.toThrow();
    expect(await prisma.stockMovement.count({ where: { inventoryItem: { productId } } })).toBe(1);
  });
  it('distinguishes omitted optional values from explicitly cleared product prices and customer emails', async () => {
    await workspaceWrite(owner, userId, 'products/' + productId, { compareAtPrice: 40 });
    await workspaceWrite(owner, userId, 'products/' + productId, { description: 'Preserve optional price' });
    expect(Number((await prisma.product.findUniqueOrThrow({ where: { id: productId } })).compareAtPrice)).toBe(40);
    await workspaceWrite(owner, userId, 'products/' + productId, { compareAtPrice: null });
    expect((await prisma.product.findUniqueOrThrow({ where: { id: productId } })).compareAtPrice).toBeNull();
    const customer = await workspaceWrite(owner, userId, 'customers', { name: 'Synthetic customer', phone: suffix, email: 'synthetic@example.test' }) as { id: string };
    await workspaceWrite(owner, userId, 'customers/' + customer.id, { notes: 'Preserve optional email' });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).email).toBe('synthetic@example.test');
    await workspaceWrite(owner, userId, 'customers/' + customer.id, { email: null });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).email).toBeNull();
  });
  it('preserves custom storefront fields while changing colors and exposes only safe settings', async () => {
    await prisma.storefrontSettings.create({ data: { merchantId: owner.merchantId!, theme: { heroTitle: 'Preserved hero', hiddenSections: ['testimonials'] } } });
    await workspaceWrite(owner, userId, 'storefront', { welcomeText: 'Welcome', isOpen: true, deliveryEnabled: true, pickupEnabled: false, minimumOrderAmount: 10, primaryColor: '#123456', accentColor: '#654321' });
    const saved = await prisma.storefrontSettings.findUniqueOrThrow({ where: { merchantId: owner.merchantId! } });
    expect((saved.theme as Record<string,unknown>).heroTitle).toBe('Preserved hero');
    const view = await workspaceRead(owner, 'settings', url) as Record<string,unknown>;
    expect(view.primaryColor).toBe('#123456'); expect(view).not.toHaveProperty('registrationToken');
    await expect(workspaceWrite(owner, userId, 'settings', { name: 'Store', description: '', phone: '', address: '', merchantId: foreign.merchantId })).rejects.toThrow();
  });
});
