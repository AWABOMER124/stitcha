import { NextRequest, NextResponse } from 'next/server';
import { checkoutOrderPaymentLink } from '@/modules/orders/services/order-payment-links.service';
import { resolvePublicOrigin } from '@/lib/public-origin';
import { enforceRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { appError } from '@/lib/http/app-response';

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (!/^[a-f0-9]{64}$/.test(token)) return NextResponse.json({ message: 'رابط غير متاح' }, { status: 404 });
    const origin = resolvePublicOrigin(request.headers);
    if (request.headers.get('origin') !== origin) return NextResponse.json({ message: 'طلب غير مسموح' }, { status: 403 });
    enforceRateLimit(`order-pay:${getClientIp(request)}`, 15, 60000);
    enforceRateLimit(`order-pay-token:${token}`, 10, 60000);
    return NextResponse.json(await checkoutOrderPaymentLink(token, origin), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) { return appError(error); }
}
