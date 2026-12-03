import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { compare } from 'bcryptjs';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/db/prisma';
import { ForbiddenError, UnauthorizedError, ValidationError } from '@/lib/errors';
import { ROLE_PERMISSIONS } from '@/lib/permissions/constants';
import { PLATFORM_ROLE_PERMISSIONS } from '@/lib/platform-permissions';

export const ACCESS_SECONDS = 900;
const REFRESH_MS = 30 * 86400_000;
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
function equal(a: string, b: string) { return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)); }
function sessionId(token: string) { const match = /^([a-zA-Z0-9]{10,64})\.[a-zA-Z0-9_-]{43}$/.exec(token); if (!match) throw new UnauthorizedError('انتهت الجلسة. سجّل الدخول مجددًا.'); return match[1]; }
function token(id: string) { return id + '.' + randomBytes(32).toString('base64url'); }
export interface BusinessContext { id: string; kind: 'merchant' | 'platform'; name: string; merchantId: string | null; branchId: string | null; role: string; permissions: string[] }

type IdentityDatabase = Pick<Prisma.TransactionClient, 'user'>;
export async function businessIdentity(userId: string, database: IdentityDatabase = prisma) {
 const user = await database.user.findUnique({ where: { id: userId }, include: { merchantUsers: { where: { isActive: true, merchant: { status: 'ACTIVE', isActive: true } }, include: { merchant: { select: { name: true } }, assignedRole: { include: { permissions: { include: { permission: true } } } } } } } });
 if (!user || user.role.startsWith('PLATFORM_') && !user.platformAccessEnabled) throw new UnauthorizedError('الحساب غير متاح.');
 const contexts: BusinessContext[] = [];
 if (user.platformAccessEnabled && PLATFORM_ROLE_PERMISSIONS[user.role]) contexts.push({ id: 'platform', kind: 'platform', name: 'إدارة وصلة', merchantId: null, branchId: null, role: user.role, permissions: [...PLATFORM_ROLE_PERMISSIONS[user.role]!] });
 for (const m of user.merchantUsers) {
  const role = m.isOwner ? 'MERCHANT_OWNER' : m.role === 'MERCHANT_OWNER' ? 'CASHIER' : m.role;
  // An explicitly assigned empty role grants nothing; never fall back to a broader role.
  const permissions = m.assignedRole ? m.assignedRole.merchantId === m.merchantId ? m.assignedRole.permissions.map(p => p.permission.name) : [] : [...ROLE_PERMISSIONS[role]];
  contexts.push({ id: 'merchant:' + m.merchantId, kind: 'merchant', merchantId: m.merchantId, branchId: m.branchId, name: m.merchant.name, role, permissions });
 }
 if (!contexts.length) throw new ForbiddenError('لا توجد عضوية أعمال فعالة لهذا الحساب.');
 return { user: { id: user.id, name: user.name ?? 'مستخدم وصلة' }, contexts, authVersion: user.authVersion };
}
async function validIdentity(row: { userId: string; authVersion: number }, database: IdentityDatabase = prisma) { const identity = await businessIdentity(row.userId, database); if (identity.authVersion !== row.authVersion) throw new UnauthorizedError('انتهت الجلسة.'); return identity; }
function publicIdentity(identity: Awaited<ReturnType<typeof businessIdentity>>) { return { user: identity.user, contexts: identity.contexts }; }

export async function businessLogin(identifier: string, password: string) {
 const user = await prisma.user.findFirst({ where: { OR: [{ email: { equals: identifier.trim(), mode: 'insensitive' } }, { phone: identifier.trim() }] }, select: { id: true, passwordHash: true } });
 // Equal-cost password work for unknown accounts, without revealing account existence.
 const hash = user?.passwordHash ?? '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
 if (!await compare(password, hash) || !user?.passwordHash) throw new UnauthorizedError('بيانات الدخول غير صحيحة.');
 const identity = await businessIdentity(user.id), now = Date.now();
 const row = await prisma.businessMobileSession.create({ data: { userId: user.id, authVersion: identity.authVersion, accessHash: tokenHash(randomBytes(32).toString('hex')), refreshHash: tokenHash(randomBytes(32).toString('hex')), accessExpiresAt: new Date(now + ACCESS_SECONDS * 1000), refreshExpiresAt: new Date(now + REFRESH_MS) } });
 const accessToken = token(row.id), refreshToken = token(row.id);
 await prisma.businessMobileSession.update({ where: { id: row.id }, data: { accessHash: tokenHash(accessToken), refreshHash: tokenHash(refreshToken) } });
 return { accessToken, refreshToken, expiresIn: ACCESS_SECONDS, ...publicIdentity(identity) };
}
export async function businessRefresh(refreshToken: string) {
 const id = sessionId(refreshToken);
 const result = await prisma.$transaction(async tx => {
  await tx.$queryRaw`SELECT id FROM business_mobile_sessions WHERE id = ${id} FOR UPDATE`;
  const row = await tx.businessMobileSession.findUnique({ where: { id } });
  if (!row || row.revokedAt || row.refreshExpiresAt.getTime() <= Date.now()) return null;
  if (!equal(row.refreshHash, tokenHash(refreshToken))) { await tx.businessMobileSession.update({ where: { id }, data: { revokedAt: new Date() } }); return null; }
  await validIdentity(row, tx);
  const accessToken = token(id), nextRefresh = token(id);
  await tx.businessMobileSession.update({ where: { id }, data: { accessHash: tokenHash(accessToken), refreshHash: tokenHash(nextRefresh), accessExpiresAt: new Date(Date.now() + ACCESS_SECONDS * 1000) } });
  return { accessToken, refreshToken: nextRefresh, expiresIn: ACCESS_SECONDS };
 });
 if (!result) throw new UnauthorizedError('انتهت الجلسة. سجّل الدخول مجددًا.');
 return result;
}
export async function requireBusinessSession(request: Request) {
 const raw = request.headers.get('authorization');
 if (!raw?.startsWith('Bearer ')) throw new UnauthorizedError('سجّل الدخول أولًا.');
 const value = raw.slice(7), id = sessionId(value);
 const row = await prisma.businessMobileSession.findUnique({ where: { id } });
 if (!row || row.revokedAt || row.accessExpiresAt.getTime() <= Date.now() || !equal(row.accessHash, tokenHash(value))) throw new UnauthorizedError('انتهت الجلسة.');
 const identity = await validIdentity(row);
 return { sessionId: row.id, ...publicIdentity(identity) };
}
export async function requireBusinessContext(request: Request) {
 const identity = await requireBusinessSession(request);
 const context = identity.contexts.find(c => c.id === request.headers.get('x-wasla-context'));
 if (!context) throw new ForbiddenError('اختر متجرًا أو جهة عمل تملك صلاحية الوصول إليها.');
 return { ...identity, context };
}
export function requireBusinessPermission(context: BusinessContext, permission: string) {
 if (context.kind === 'merchant' && context.role === 'MERCHANT_OWNER') return;
 if (!context.permissions.includes(permission)) throw new ForbiddenError('لا تملك صلاحية هذا الإجراء.');
}
export async function businessLogout(refreshToken: string) {
 let id: string; try { id = sessionId(refreshToken); } catch { return; }
 await prisma.businessMobileSession.updateMany({ where: { id, refreshHash: tokenHash(refreshToken), revokedAt: null }, data: { revokedAt: new Date() } });
}
export async function readBusinessJson(request: Request) {
 if (Number(request.headers.get('content-length') ?? 0) > 8192) throw new ValidationError('الطلب كبير جدًا.');
 const reader = request.body?.getReader(), chunks: Uint8Array[] = []; let size = 0;
 if (reader) while (true) {
  const chunk = await reader.read(); if (chunk.done) break;
  size += chunk.value.byteLength;
  if (size > 8192) { await reader.cancel(); throw new ValidationError('الطلب كبير جدًا.'); }
  chunks.push(chunk.value);
 }
 const body = Buffer.concat(chunks).toString('utf8');
 try { return JSON.parse(body); } catch { throw new ValidationError('بيانات غير صالحة.'); }
}
