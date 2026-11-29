import { z } from 'zod';
import { businessData, businessError } from '@/modules/business-mobile/http';
import { businessLogin, businessRefresh, businessLogout, readBusinessJson, requireBusinessContext, requireBusinessSession } from '@/modules/business-mobile/session';
import { businessOverview, businessOrders, businessOrder, businessMerchants } from '@/modules/business-mobile/queries';
import { enforceRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { getPublicOrigin } from '@/lib/public-origin';
import { businessSalesOptions, businessSalesProducts, businessSalesList, businessSalesDetail, businessSalesCreate, businessSalesUpdate, businessSalesDecision } from '@/modules/business-mobile/sales';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const credentials = z.object({ identifier: z.string().trim().min(1).max(254), password: z.string().min(1).max(256) }).strict();
const refresh = z.object({ refreshToken: z.string().min(1).max(256) }).strict();
async function handle(request: Request) {
 try {
  if (process.env.BUSINESS_MOBILE_ENABLED !== 'true') return Response.json({ message: 'تطبيق الأعمال قيد التجهيز.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const ip = getClientIp(request), url = new URL(request.url), path = url.pathname.replace(/^\/api\/business\//, '');
  enforceRateLimit('business-api:' + ip, 120, 60000);
  if (request.method === 'POST' && path === 'auth/login') {
   enforceRateLimit('login-ip:' + ip, 20, 15 * 60000);
   const body = credentials.parse(await readBusinessJson(request));
   enforceRateLimit('login-id:' + body.identifier.toLowerCase(), 8, 15 * 60000);
   return businessData(await businessLogin(body.identifier, body.password));
  }
  if (request.method === 'POST' && path === 'auth/refresh') return businessData(await businessRefresh(refresh.parse(await readBusinessJson(request)).refreshToken));
  if (request.method === 'POST' && path === 'auth/logout') { await businessLogout(refresh.parse(await readBusinessJson(request)).refreshToken); return businessData({ loggedOut: true }); }
  if (request.method === 'GET' && path === 'me') { const { user, contexts } = await requireBusinessSession(request); return businessData({ user, contexts }); }
  if (request.method === 'GET' || request.method === 'POST') {
   const { context, user } = await requireBusinessContext(request);
   const sale = /^sales\/([a-zA-Z0-9_-]{1,64})(?:\/(decision))?$/.exec(path);
   if (request.method === 'POST') {
    if (path === 'sales') return businessData(await businessSalesCreate(context, user.id, await readBusinessJson(request)));
    if (sale) return businessData(await (sale[2] ? businessSalesDecision(context, user.id, sale[1], await readBusinessJson(request)) : businessSalesUpdate(context, user.id, sale[1], await readBusinessJson(request))));
    return Response.json({ message: 'المسار غير متاح.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
   }
   if (path === 'sales/options') return businessData(await businessSalesOptions(context, user.id));
   if (path === 'sales/products') return businessData(await businessSalesProducts(context, user.id, url));
   if (path === 'sales') return businessData(await businessSalesList(context, user.id, url));
   if (sale && !sale[2]) return businessData(await businessSalesDetail(context, user.id, sale[1], await getPublicOrigin()));
   if (path === 'overview') return businessData(await businessOverview(context));
   if (path === 'orders') return businessData(await businessOrders(context, url));
   if (/^orders\/[a-zA-Z0-9_-]{1,64}$/.test(path)) return businessData(await businessOrder(context, path.slice(7)));
   if (path === 'merchants') return businessData(await businessMerchants(context, url));
  }
  return Response.json({ message: 'المسار غير متاح.' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
 } catch (error) { return businessError(error); }
}
export const GET = handle;
export const POST = handle;
