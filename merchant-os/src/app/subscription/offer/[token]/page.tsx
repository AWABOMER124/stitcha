import Link from 'next/link';
import { auth } from '@/lib/auth/config';
import { redirect, notFound } from 'next/navigation';
import { openSubscriptionOffer, getSubscriptionOffer } from '@/modules/merchant-subscriptions/admin-subscriptions.service';
import { NotFoundError } from '@/lib/errors';
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false }, referrer: 'no-referrer' as const };
export default async function SubscriptionOfferPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ problem?: string }> }) {
  const { token } = await params, session = await auth();
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) notFound();
  if (!session?.user?.merchantId) redirect(`/login?callbackUrl=${encodeURIComponent(`/subscription/offer/${token}`)}`);
  if (!['MERCHANT_OWNER','MERCHANT_ADMIN'].includes(session.user.role)) notFound();
  const offer = await getSubscriptionOffer(session.user.merchantId, token).catch(error => { if (error instanceof NotFoundError) notFound(); throw error; });
  const used = !!offer.redeemedAt, expired = offer.expiresAt <= new Date() || !!offer.revokedAt;
  async function acceptOffer() {
    'use server';
    const current = await auth();
    if (!current?.user?.merchantId || !['MERCHANT_OWNER','MERCHANT_ADMIN'].includes(current.user.role)) redirect('/login');
    let id: string;
    try { id = (await openSubscriptionOffer(current.user.merchantId, token)).id; }
    catch { redirect(`/subscription/offer/${token}?problem=1`); }
    redirect(`/dashboard/subscription/checkout?request=${id}`);
  }
  return <div className="mx-auto max-w-xl space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-7">
    <p className="text-sm font-bold text-[var(--primary)]">عرض خاص لمتجرك</p><h1 className="text-2xl font-black">{offer.plan.name}</h1>
    <p className="text-3xl font-black" dir="ltr">{Number(offer.amount).toLocaleString('ar-SA')} {offer.currency}</p>
    <p>{offer.billingInterval === 'YEARLY' ? 'اشتراك سنة واحدة' : 'اشتراك شهر واحد'} · دفعة واحدة دون تجديد تلقائي</p>
    <p className="text-sm text-[var(--muted-foreground)]">صالح حتى {offer.expiresAt.toLocaleDateString('ar-SA')}. تُفعّل الباقة بعد تأكيد السداد، أو موافقة الأدمن على التحويل.</p>
    {used || expired ? <p role="status" className="rounded-xl bg-amber-50 p-4 text-amber-900">{used ? 'تم استخدام هذا الرابط بالفعل.' : 'انتهت صلاحية هذا العرض. اطلب رابطًا جديدًا.'}</p> : <form action={acceptOffer}><button className="min-h-12 w-full rounded-xl bg-[var(--primary)] p-3 font-bold text-white">قبول العرض والمتابعة للسداد</button></form>}
    {(await searchParams).problem && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-900">تعذر بدء العرض. راجع أي عملية سداد أو اشتراك متجدد قائم قبل المحاولة مجددًا.</p>}
    <Link href="/dashboard/subscription" className="inline-block font-bold text-[var(--primary)]">العودة إلى الباقات</Link>
  </div>;
}
