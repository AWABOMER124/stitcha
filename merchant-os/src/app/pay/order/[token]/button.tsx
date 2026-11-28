'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function OrderPaymentButton({ token }: { token: string }) {
  const [pending, setPending] = useState(false);const [error, setError] = useState('');const router = useRouter();
  async function pay() {
    setPending(true);setError('');
    try {
      const response = await fetch(`/api/orders/pay/${token}/checkout`, { method: 'POST' });const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'تعذر بدء الدفع. حاول مجددًا.');
      if (data.checkoutUrl) window.location.assign(data.checkoutUrl);else { router.refresh();setPending(false); }
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذر الاتصال.');setPending(false); }
  }
  return <div className="mt-6 space-y-3">{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}<button disabled={pending} onClick={pay} className="min-h-14 w-full rounded-xl bg-teal-700 px-4 py-4 text-base font-bold text-white disabled:opacity-50">{pending ? 'جارٍ تجهيز الدفع…' : 'المتابعة إلى الدفع الآمن'}</button><p className="text-center text-xs leading-6 text-slate-500">لا تحتاج إلى إنشاء حساب. تتحدث الحالة بعد تأكيد بوابة الدفع.</p><button onClick={() => router.refresh()} className="min-h-11 w-full text-sm font-bold text-teal-700">تحديث حالة الدفع</button></div>;
}
