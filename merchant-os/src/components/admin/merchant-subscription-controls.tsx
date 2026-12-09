'use client';
import { useActionState, useState } from 'react';
import { grantMerchantPlanAction, createSubscriptionOfferAction } from '@/modules/merchant-subscriptions/admin-actions';

export function MerchantSubscriptionControls({ merchantId, currency, plans }: { merchantId: string; currency: string; plans: { id: string; name: string; code: string }[] }) {
  const [grant, grantAction, granting] = useActionState(grantMerchantPlanAction, undefined);
  const [offer, offerAction, creating] = useActionState(createSubscriptionOfferAction, undefined);
  const [copied, setCopied] = useState(false);
  const input = 'mt-2 min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2';
  const planSelect = <label className="text-sm font-bold">الباقة<select name="planId" required className={input}>{plans.map(p => <option key={p.id} value={p.id}>{p.name} · {p.code}</option>)}</select></label>;
  return <section className="grid gap-5 xl:grid-cols-2">
    <form action={grantAction} className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
      <input type="hidden" name="merchantId" value={merchantId}/><h2 className="text-lg font-black">منح باقة للتاجر</h2><p className="text-sm text-[var(--muted-foreground)]">تفعيل بدون تحصيل أو تجديد تلقائي، حتى نهاية المدة المحددة.</p>
      {planSelect}<label className="block text-sm font-bold">مدة المنح بالأيام<input className={input} name="days" type="number" min="1" max="366" defaultValue="30" required/></label>
      <label className="block text-sm font-bold">سبب المنح<input className={input} name="reason" minLength={3} maxLength={500} required/></label>
      <label className="flex gap-2 text-sm"><input name="clearOverrides" type="checkbox" defaultChecked/>استخدام مزايا الباقة وإزالة تخصيصات الميزات السابقة</label>
      <button disabled={granting || !plans.length} className="min-h-11 w-full rounded-xl bg-[var(--primary)] px-4 py-3 font-bold text-white disabled:opacity-50">{granting ? 'جارٍ التفعيل…' : 'منح الباقة وتفعيلها'}</button>
      {grant?.success && <p role="status" className="text-sm text-emerald-700">فُعّلت الباقة حتى {new Date(grant.data.endsAt).toLocaleDateString('ar-SA')}.</p>}{grant && !grant.success && <p role="alert" className="text-sm text-red-700">{grant.error}</p>}
    </form>
    <form action={offerAction} className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5">
      <input type="hidden" name="merchantId" value={merchantId}/><h2 className="text-lg font-black">رابط اشتراك بسعر خاص</h2><p className="text-sm text-[var(--muted-foreground)]">مخصص لهذا التاجر، لفترة واحدة، ويُستخدم لسداد ناجح واحد. لا يغيّر سعر الباقة العام.</p>
      {planSelect}<div className="grid grid-cols-2 gap-3"><label className="text-sm font-bold">السعر · {currency}<input className={input} name="amount" type="number" min="0.01" max="1000000" step="0.01" required/></label><label className="text-sm font-bold">مدة الاشتراك<select className={input} name="billingInterval"><option value="MONTHLY">شهر واحد</option><option value="YEARLY">سنة واحدة</option></select></label></div>
      <label className="block text-sm font-bold">صلاحية الرابط بالأيام<input className={input} name="validDays" type="number" min="1" max="30" defaultValue="7" required/></label>
      <button disabled={creating || !plans.length} className="min-h-11 w-full rounded-xl bg-[var(--primary)] px-4 py-3 font-bold text-white disabled:opacity-50">{creating ? 'جارٍ الإنشاء…' : 'إنشاء الرابط الخاص'}</button>
      {offer?.success && <div className="space-y-2 rounded-xl bg-emerald-50 p-3"><label className="text-xs font-bold">انسخ الرابط وأرسله للتاجر<input aria-label="رابط الاشتراك الخاص" readOnly dir="ltr" className={input} value={offer.data.url}/></label><button type="button" onClick={async () => { try { await navigator.clipboard.writeText(offer.data.url); setCopied(true); } catch { setCopied(false); } }} className="min-h-11 font-bold text-emerald-800">{copied ? 'تم النسخ' : 'نسخ الرابط'}</button></div>}{offer && !offer.success && <p role="alert" className="text-sm text-red-700">{offer.error}</p>}
    </form>
  </section>;
}
