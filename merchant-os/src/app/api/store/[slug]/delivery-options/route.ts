import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { getMerchantBySlug } from '@/modules/storefront/services/storefront.service';
import { customerDeliveryOptions, hasCustomerRates } from '@/modules/delivery-partners/services/customer-delivery-pricing.service';

const querySchema = z.object({ state: z.string().trim().max(120), city: z.string().trim().max(120), district: z.string().trim().max(120).optional() });
export async function GET(request: NextRequest, context: RouteContext<'/api/store/[slug]/delivery-options'>) {
  const { slug } = await context.params;
  if (!checkRateLimit(`delivery-options:${slug}:${getClientIp(request)}`, 60, 60_000)) return NextResponse.json({ error: 'حاول بعد قليل.' }, { status: 429 });
  const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!query.success) return NextResponse.json({ error: 'عنوان غير صالح.' }, { status: 400 });
  const merchant = await getMerchantBySlug(slug);
  if (!merchant) return NextResponse.json({ error: 'المتجر غير موجود.' }, { status: 404 });
  const [options, configured] = await Promise.all([customerDeliveryOptions(merchant.id, query.data), hasCustomerRates(merchant.id)]);
  return NextResponse.json({ options, configured }, { headers: { 'cache-control': 'no-store' } });
}
