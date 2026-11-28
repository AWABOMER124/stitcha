'use client';
import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale } from '@/lib/i18n/context';
import { DeliveryAddressFields } from '@/components/orders/delivery-address-fields';
import type { CustomerDeliveryOption } from '@/modules/delivery-partners/services/customer-delivery-pricing.service';
import { DeliveryLocationPicker } from '@/components/orders/delivery-location-picker';

type CartItem = { productId: string; name: string; basePrice: number; quantity: number; selectedModifiers: { groupName: string; optionName: string; price: number }[]; notes: string; totalPrice: number };
type PaymentAccount = { id: string; channel: string; label: string; accountName: string; accountNumber: string; instructions: string | null };
export type Merchant = { subscriptionMarket?: string; currency?: string; id: string; name: string; slug: string; storefrontSettings: { theme: unknown; isOpen: boolean; minimumOrderAmount: number | string; deliveryEnabled: boolean; pickupEnabled: boolean } | null; storePaymentAccounts: PaymentAccount[] };

export function CheckoutClient({ merchant, slug, usdToSdgRate, onlinePaymentsEnabled, onlineProvider = 'STRIPE' }: { merchant: Merchant; slug: string; usdToSdgRate: number; onlinePaymentsEnabled: boolean; onlineProvider?: 'STRIPE' | 'PAYMOB' }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { dict, dir, locale } = useLocale();
  const t = dict.storefrontPublic;
  const ar = locale === 'ar';
  const currency = merchant.currency || 'SDG';
  const settings = merchant.storefrontSettings;
  const theme = (settings?.theme ?? {}) as Record<string, string>;
  const primary = theme.primaryColor ?? '#b91c1c';

  const [cart, setCart] = useState<CartItem[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<'PICKUP' | 'MERCHANT_DELIVERY'>(() =>
    settings?.pickupEnabled === false && settings.deliveryEnabled !== false
      ? 'MERCHANT_DELIVERY'
      : 'PICKUP',
  );
  const [address, setAddress] = useState('');
  const [deliveryLocation, setDeliveryLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'MANUAL_TRANSFER' | 'ONLINE'>('CASH');
  const [paymentAccountId, setPaymentAccountId] = useState(merchant.storePaymentAccounts[0]?.id ?? '');
  const [transactionRef, setTransactionRef] = useState('');
  const [senderName, setSenderName] = useState('');
  const [transferredAt, setTransferredAt] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [shippingAddress, setShippingAddress] = useState({ state: '', city: '', district: '' });
  const [shippingOptions, setShippingOptions] = useState<CustomerDeliveryOption[]>([]);
  const [shippingPartnerId, setShippingPartnerId] = useState('');
  const [shippingConfigured, setShippingConfigured] = useState(false), [shippingLoading, setShippingLoading] = useState(false), [shippingError, setShippingError] = useState('');
  const [shippingRefresh, setShippingRefresh] = useState(0);

  function updateShippingAddress(next: typeof shippingAddress) {
    if (next.state === shippingAddress.state && next.city === shippingAddress.city && next.district === shippingAddress.district) return;
    setShippingAddress(next); setShippingOptions([]); setShippingPartnerId(''); setShippingError(''); setError(''); setShippingLoading(!!next.state && !!next.city);
  }
  function chooseMethod(next: 'PICKUP' | 'MERCHANT_DELIVERY') {
    setMethod(next); setShippingAddress({ state: '', city: '', district: '' });
    setShippingOptions([]); setShippingPartnerId(''); setShippingLoading(false); setShippingError(''); setShippingConfigured(false);
  }
  useEffect(() => {
    if (method === 'PICKUP' || !shippingAddress.state || !shippingAddress.city) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setShippingLoading(true); setShippingError('');
      try {
        const query = new URLSearchParams(shippingAddress);
        const r = await fetch(`/api/store/${encodeURIComponent(slug)}/delivery-options?${query}`, { signal: controller.signal, cache: 'no-store' });
        if (!r.ok) throw new Error();
        const data = await r.json() as { options: CustomerDeliveryOption[]; configured: boolean };
        if (controller.signal.aborted) return;
        setShippingOptions(data.options); setShippingConfigured(data.configured);
        setShippingPartnerId(current => data.options.some(o => o.partnerId === current) ? current : data.options[0]?.partnerId ?? '');
      } catch {
        if (!controller.signal.aborted) { setShippingOptions([]); setShippingPartnerId(''); setShippingError(ar ? 'تعذر تحميل أسعار التوصيل. حاول مرة أخرى.' : 'Could not load delivery prices. Please try again.'); }
      } finally { if (!controller.signal.aborted) setShippingLoading(false); }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [slug, method, shippingAddress, shippingRefresh, ar]);
  const selectedShipping = shippingOptions.find(o => o.partnerId === shippingPartnerId);
  const deliveryFee = method === 'PICKUP' ? 0 : selectedShipping?.fee ?? 0;

  useEffect(() => {
    // Restore after hydration because localStorage is unavailable during SSR.
    const restore = window.setTimeout(() => {
      const raw = sp.get('cart');
      if (raw) {
        try {
          const parsed = JSON.parse(decodeURIComponent(raw));
          if (Array.isArray(parsed) && parsed.every((item) => item && typeof item.productId === 'string' && Number.isInteger(item.quantity) && item.quantity > 0 && Number.isFinite(item.totalPrice))) {
            setCart(parsed);
          } else {
            setError(ar ? 'السلة غير صالحة أو انتهت صلاحيتها. ارجع للمتجر وأضف المنتجات من جديد.' : 'Your cart is invalid or expired. Please return to the store and add items again.');
          }
        } catch {
          setError(ar ? 'تعذر قراءة السلة. ارجع للمتجر وأضف المنتجات من جديد.' : 'Could not read your cart. Please return to the store and add items again.');
        }
        return;
      }

      const saved = localStorage.getItem(`cart-${slug}`);
      if (saved) {
        try { setCart(JSON.parse(saved)); } catch { /* Ignore stale local carts. */ }
      }
    }, 0);

    return () => window.clearTimeout(restore);
  }, [slug, sp, ar]);

  const subtotal = cart.reduce((s, i) => s + i.totalPrice, 0);
  const total = Math.round((subtotal + deliveryFee) * 100) / 100;
  const minOrder = Number(settings?.minimumOrderAmount ?? 0);

  function captureLocation() {
    if (!navigator.geolocation) {
      setError(ar ? 'المتصفح لا يدعم تحديد الموقع.' : 'Your browser does not support location access.');
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setDeliveryLocation({ lat: coords.latitude, lng: coords.longitude });
        setLocating(false);
      },
      () => {
        setError(ar ? 'تعذر تحديد موقعك. اسمح بالوصول للموقع ثم حاول مرة أخرى.' : 'Could not get your location. Allow location access and try again.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) { setError(ar ? 'سلتك فارغة. ارجع للمتجر وأضف منتجاً قبل إتمام الطلب.' : 'Your cart is empty. Return to the store and add a product first.'); return; }
    if (!name.trim() || !phone.trim()) { setError(t.errNameRequired); return; }
    if (method === 'MERCHANT_DELIVERY' && !address.trim()) { setError(t.errAddressRequired); return; }
    if (method === 'MERCHANT_DELIVERY' && (shippingLoading || shippingError || (shippingConfigured && !selectedShipping))) { setError(shippingError || (ar ? 'اختر عنوانًا تغطيه إحدى شركات الشحن المفعلة وانتظر تحميل سعر التوصيل.' : 'Choose a covered delivery address and wait for shipping prices.')); return; }
    if (method === 'MERCHANT_DELIVERY' && selectedShipping && paymentMethod === 'CASH' && !selectedShipping.supportsCod) { setError(ar ? 'شركة الشحن المختارة لا تدعم الدفع عند الاستلام. اختر الدفع الإلكتروني أو شركة أخرى.' : 'This carrier does not support cash on delivery.'); return; }
    if (subtotal < minOrder) { setError(t.errMinOrder.replace('{min}', String(minOrder))); return; }
    if (paymentMethod === 'MANUAL_TRANSFER' && (!paymentAccountId || transactionRef.trim().length < 4 || !proof)) { setError(ar ? 'اختر حساب التحويل، أدخل رقم العملية، وارفع الإشعار.' : 'Select an account, enter the transaction reference, and upload the receipt.'); return; }
    setLoading(true);
    setError('');
    const addressForm = new FormData(e.currentTarget as HTMLFormElement);
    const form = new FormData();
    form.set('customerName', name); form.set('customerPhone', phone); form.set('deliveryMethod', method);
    form.set('expectedTotal', String(total));
    if (method === 'MERCHANT_DELIVERY') {
      form.set('customerAddress', address);
      for (const field of ['customerState', 'customerCity', 'customerDistrict', 'customerAddressDescription', 'customerShortAddress', 'deliveryAddressVersion']) form.set(field, String(addressForm.get(field) ?? ''));
      if (shippingPartnerId) form.set('deliveryPartnerId', shippingPartnerId);
      form.set('expectedDeliveryFee', String(deliveryFee));
      if (deliveryLocation) {
        form.set('deliveryLat', String(deliveryLocation.lat));
        form.set('deliveryLng', String(deliveryLocation.lng));
      }
    }
    if (notes) form.set('notes', notes);
    form.set('items', JSON.stringify(cart.map(i => ({ productId: i.productId, quantity: i.quantity }))));
    form.set('paymentMethod', paymentMethod);
    if (paymentMethod === 'MANUAL_TRANSFER') {
      form.set('paymentAccountId', paymentAccountId); form.set('transactionRef', transactionRef); form.set('senderName', senderName);
      if (transferredAt) form.set('transferredAt', transferredAt);
      if (proof) form.set('proof', proof);
    }
    let result: { orderId?: string; checkoutUrl?: string; error?: string };
    try {
      const response = await fetch(`/api/store/${encodeURIComponent(slug)}/orders`, { method: 'POST', body: form });
      result = await response.json().catch(() => ({ error: ar ? 'تعذر التواصل مع المتجر. حاول مرة أخرى.' : 'Could not reach the store. Please try again.' })) as { orderId?: string; checkoutUrl?: string; error?: string };
      if (!response.ok || !result.orderId) throw new Error(result.error || t.errGeneric);
    } catch (caught) {
      setLoading(false); setError(caught instanceof TypeError ? (ar ? 'انقطع الاتصال أثناء إرسال الطلب. راجع طلباتك أو تواصل مع المتجر قبل إعادة الإرسال.' : 'The connection was interrupted. Check your orders or contact the store before submitting again.') : caught instanceof Error ? caught.message : t.errGeneric); return;
    }
    setLoading(false);
    if (result.checkoutUrl) {
      window.location.assign(result.checkoutUrl);
      return;
    }
    localStorage.removeItem(`cart-${slug}`);
    router.push(`/store/${slug}/order/${result.orderId}`);
  }

  return (
    <div dir={dir} className="min-h-screen bg-stone-50">
      <style>{`:root{--sp:${primary}}`}</style>
      <header className="bg-white border-b border-stone-200 sticky top-0 z-10">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center gap-3">
          <button onClick={() => router.back()} className="text-stone-500 hover:text-stone-700">
            <svg className="w-5 h-5 rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          </button>
          <h1 className="font-bold text-stone-900">{t.checkoutTitle}</h1>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="max-w-lg mx-auto px-4 py-6 space-y-5">
        {/* Order Summary */}
        <div className="bg-white rounded-2xl border border-stone-100 p-4 space-y-3">
          <h2 className="font-bold text-stone-900">{t.orderSummary}</h2>
          {cart.map((item, i) => (
            <div key={i} className="flex justify-between text-sm">
              <div>
                <span className="font-medium text-stone-800">{item.name}</span>
                {item.selectedModifiers.length > 0 && <span className="text-stone-400 text-xs block">{item.selectedModifiers.map(m => m.optionName).join('، ')}</span>}
              </div>
              <span className="text-stone-600 whitespace-nowrap">{item.quantity} × {item.totalPrice.toLocaleString()} {currency}</span>
            </div>
          ))}
          {method === 'MERCHANT_DELIVERY' && <div className="flex justify-between text-sm"><span>{ar ? 'التوصيل' : 'Delivery'}</span><span>{shippingLoading ? '…' : !shippingAddress.city ? (ar ? 'بعد اختيار العنوان' : 'After choosing the address') : shippingConfigured && !selectedShipping ? (ar ? 'غير متوفر' : 'Unavailable') : deliveryFee === 0 ? (ar ? 'مجاني' : 'Free') : `${deliveryFee.toLocaleString()} ${currency}`}</span></div>}
          <div className="border-t border-stone-100 pt-3 flex justify-between font-bold">
            <span>{t.total}</span>
            <span style={{ color: primary }}>{total.toLocaleString()} {currency}</span>
          </div>
        </div>

        {/* Contact */}
        <div className="bg-white rounded-2xl border border-stone-100 p-4 space-y-3">
          <h2 className="font-bold text-stone-900">{t.yourDetails}</h2>
          <div>
            <label className="text-sm text-stone-600 mb-1 block">{t.nameLabel}</label>
            <input value={name} onChange={e => setName(e.target.value)} required placeholder={t.fullNamePlaceholder} className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[var(--sp)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--sp)_15%,transparent)]" />
          </div>
          <div>
            <label className="text-sm text-stone-600 mb-1 block">{t.phoneLabel}</label>
            <input value={phone} onChange={e => setPhone(e.target.value)} required minLength={7} maxLength={32} type="tel" inputMode="tel" placeholder={merchant.subscriptionMarket === 'SA' ? '+966 5X XXX XXXX' : '+249 9XX XXX XXX'} className="w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[var(--sp)]" />
          </div>
        </div>

        {/* Delivery Method */}
        <div className="bg-white rounded-2xl border border-stone-100 p-4 space-y-3">
          <h2 className="font-bold text-stone-900">{t.deliveryMethodTitle}</h2>
          <div className="grid grid-cols-2 gap-3">
            {settings?.pickupEnabled !== false && (
              <button type="button" onClick={() => chooseMethod('PICKUP')} className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 text-sm font-medium transition-all ${method === 'PICKUP' ? 'border-[var(--sp)] bg-[color-mix(in_srgb,var(--sp)_8%,white)]' : 'border-stone-100 text-stone-500 hover:border-stone-200'}`} style={method === 'PICKUP' ? { color: primary } : {}}>
                <span className="text-2xl">🏪</span> {t.pickupOption}
              </button>
            )}
            {settings?.deliveryEnabled !== false && (
              <button type="button" onClick={() => chooseMethod('MERCHANT_DELIVERY')} className={`flex flex-col items-center gap-2 p-4 rounded-xl border-2 text-sm font-medium transition-all ${method === 'MERCHANT_DELIVERY' ? 'border-[var(--sp)] bg-[color-mix(in_srgb,var(--sp)_8%,white)]' : 'border-stone-100 text-stone-500 hover:border-stone-200'}`} style={method === 'MERCHANT_DELIVERY' ? { color: primary } : {}}>
                <span className="text-2xl">🚚</span> {t.deliveryOption}
              </button>
            )}
          </div>
          {method === 'MERCHANT_DELIVERY' && (
            <div className="space-y-3">
              <DeliveryAddressFields country={merchant.subscriptionMarket} locale={locale} onLocationChange={() => setDeliveryLocation(null)} onAddressChange={updateShippingAddress} />
              {shippingLoading && <p role="status" className="text-sm text-stone-500">{ar ? 'جارٍ تحميل خيارات التوصيل…' : 'Loading delivery options…'}</p>}
              {shippingError && <div role="alert" className="space-y-2 rounded-xl bg-red-50 p-3 text-sm text-red-700"><p>{shippingError}</p><button type="button" disabled={shippingLoading} onClick={() => { setShippingError(''); setError(''); setShippingLoading(true); setShippingRefresh(v => v + 1); }} className="min-h-11 rounded-xl border border-red-200 px-4 font-bold">{ar ? 'إعادة تحميل خيارات الشحن' : 'Retry shipping options'}</button></div>}
              {shippingOptions.length > 0 && <fieldset className="space-y-2"><legend className="mb-2 text-sm font-bold">{ar ? 'شركة الشحن' : 'Shipping company'}</legend>{shippingOptions.map(option => <label key={option.partnerId} className="flex min-h-12 items-center gap-3 rounded-xl border border-stone-200 p-3 text-sm"><input type="radio" name="shippingCompany" checked={shippingPartnerId === option.partnerId} onChange={() => setShippingPartnerId(option.partnerId)}/><span className="min-w-0 flex-1 break-words">{option.name}</span><strong>{option.fee === 0 ? (ar ? 'مجاني' : 'Free') : `${option.fee} ${option.currency}`}</strong></label>)}</fieldset>}
              {!shippingLoading && shippingConfigured && shippingAddress.city && shippingOptions.length === 0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{ar ? 'لا تتوفر تسعيرة شحن لهذا العنوان. راجع المدينة والحي أو تواصل مع المتجر.' : 'No shipping price is available for this address. Check your city and district or contact the store.'}</p>}
              <label className="block text-sm font-bold">{ar ? "العنوان التفصيلي (الشارع والمبنى)" : "Detailed address (street and building)"}<input maxLength={500} value={address} onChange={e => { setAddress(e.target.value); setDeliveryLocation(null); }} required placeholder={t.addressPlaceholder} className="mt-1 w-full border border-stone-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-[var(--sp)]" /></label>
              <button type="button" onClick={captureLocation} disabled={locating} className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm font-semibold text-stone-700 disabled:opacity-50">
                {locating ? (ar ? 'جارٍ تحديد الموقع…' : 'Getting location…') : deliveryLocation ? (ar ? '✓ تم حفظ موقع التوصيل' : '✓ Delivery location saved') : (ar ? '📍 تحديد موقعي للتوصيل الدقيق' : '📍 Use my precise delivery location')}
              </button>
              <DeliveryLocationPicker value={deliveryLocation} onChange={setDeliveryLocation} country={merchant.subscriptionMarket} locale={locale}/>
              <p className="text-xs text-stone-500">{ar ? 'نقطة الموقع اختيارية وتساعد شركة الشحن في الوصول للمبنى. أكمل بيانات العنوان المكتوب أيضًا.' : 'A map pin is optional and helps the carrier locate your building. Complete the written address too.'}</p>
            </div>
          )}
        </div>

        {/* Notes */}
        <div className="bg-white rounded-2xl border border-stone-100 p-4">
          <label className="font-bold text-stone-900 block mb-2">{t.notesForMerchant}</label>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder={t.notesPlaceholder} className="w-full border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none resize-none" />
        </div>

        {/* Payment */}
        <div className="bg-white rounded-2xl border border-stone-100 p-4 space-y-3">
          <h2 className="font-bold text-stone-900 mb-3">{t.paymentMethodTitle}</h2>
          <button type="button" onClick={() => setPaymentMethod('CASH')} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-start ${paymentMethod === 'CASH' ? 'border-[var(--sp)] bg-[color-mix(in_srgb,var(--sp)_6%,white)]' : 'border-stone-200'}`}><span className="text-xl">💵</span><span className="text-sm text-stone-700">{t.cashOnDelivery}</span></button>
          {onlinePaymentsEnabled && <button type="button" onClick={() => setPaymentMethod('ONLINE')} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-start ${paymentMethod === 'ONLINE' ? 'border-[var(--sp)] bg-[color-mix(in_srgb,var(--sp)_6%,white)]' : 'border-stone-200'}`}><span className="text-xl">💳</span><span className="text-sm text-stone-700">{ar ? 'دفع إلكتروني آمن عبر وصلة' : 'Secure online payment via WASLA'}</span></button>}
          {paymentMethod === 'ONLINE' && <p className="rounded-xl bg-indigo-50 p-3 text-xs text-indigo-900">{onlineProvider === 'PAYMOB' ? (ar ? 'دفع آمن بالريال السعودي. البائع: مؤسسة فهد لاين. يُؤكّد الطلب بعد مطابقة الدفع.' : 'Secure payment in SAR. Seller: Fahd Line Establishment.') : currency === 'SDG' ? (ar ? `سيتم تحصيل ما يعادل تقريباً ${(total / usdToSdgRate).toFixed(2)} USD وفق سعر الصرف المعتمد وقت الدفع.` : `You will be charged approximately ${(total / usdToSdgRate).toFixed(2)} USD.`) : (ar ? `دفع آمن بعملة ${currency}.` : `Secure payment in ${currency}.`)}</p>}
          {merchant.storePaymentAccounts.length > 0 && <button type="button" onClick={() => setPaymentMethod('MANUAL_TRANSFER')} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-start ${paymentMethod === 'MANUAL_TRANSFER' ? 'border-[var(--sp)] bg-[color-mix(in_srgb,var(--sp)_6%,white)]' : 'border-stone-200'}`}><span className="text-xl">🏦</span><span className="text-sm text-stone-700">{ar ? 'تحويل بنكك أو ماي كاشي' : 'Bankak or MyCashy transfer'}</span></button>}
          {paymentMethod === 'MANUAL_TRANSFER' && <div className="space-y-3 rounded-xl bg-stone-50 p-3">
            <p className="text-sm text-stone-600">{ar ? 'حوّل المبلغ الكامل ثم ارفع إشعار التحويل. سيؤكد المتجر الطلب بعد المطابقة.' : 'Transfer the full amount and upload the receipt. The store confirms after review.'}</p>
            <div className="grid gap-2">{merchant.storePaymentAccounts.map(account => <button key={account.id} type="button" onClick={() => setPaymentAccountId(account.id)} className={`rounded-xl border p-3 text-start ${paymentAccountId === account.id ? 'border-[var(--sp)] bg-white' : 'border-stone-200'}`}><strong className="block text-sm">{account.label}</strong><span className="block text-xs text-stone-500">{account.accountName}</span><span className="block font-mono text-sm">{account.accountNumber}</span>{account.instructions && <span className="mt-1 block text-xs text-stone-500">{account.instructions}</span>}</button>)}</div>
            <p className="rounded-lg bg-white p-3 text-sm">{ar ? 'المبلغ المطلوب' : 'Amount due'}: <strong>{total.toLocaleString()} {currency}</strong></p>
            <input value={transactionRef} onChange={e => setTransactionRef(e.target.value)} required minLength={4} maxLength={100} placeholder={ar ? 'رقم العملية' : 'Transaction reference'} className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm"/>
            <input value={senderName} onChange={e => setSenderName(e.target.value)} maxLength={120} placeholder={ar ? 'اسم المحوّل (اختياري)' : 'Sender name (optional)'} className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm"/>
            <input value={transferredAt} onChange={e => setTransferredAt(e.target.value)} type="datetime-local" className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm"/>
            <label className="block rounded-xl border border-dashed border-stone-300 bg-white p-3 text-sm text-stone-600">{ar ? 'إشعار التحويل (صورة أو PDF، حتى 10MB)' : 'Transfer receipt (image or PDF, up to 10MB)'}<input onChange={e => setProof(e.target.files?.[0] ?? null)} required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="mt-2 block w-full text-xs"/></label>
          </div>}
        </div>

        {cart.length === 0 && !error && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-800"><p>سلتك فارغة.</p><button type="button" onClick={() => router.push(`/store/${slug}`)} className="mt-2 font-bold underline">العودة للمتجر</button></div>}
        {error && <p role="alert" aria-live="polite" className="text-sm text-red-600 text-center bg-red-50 rounded-xl py-2.5">{error}</p>}

        <button type="submit" disabled={loading || cart.length === 0} className="w-full py-4 rounded-2xl text-white font-bold text-base disabled:opacity-50 transition-all active:scale-95 shadow-lg" style={{ background: primary }}>
          {loading ? t.placingOrder : paymentMethod === 'ONLINE' ? (ar ? `المتابعة للدفع — ${total.toLocaleString()} ${currency}` : `Continue to payment — ${total.toLocaleString()} ${currency}`) : `${t.confirmOrder} — ${total.toLocaleString()} ${currency}`}
        </button>
      </form>
    </div>
  );
}
