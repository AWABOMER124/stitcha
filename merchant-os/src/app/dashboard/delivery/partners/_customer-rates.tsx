'use client';
import { useId, useState, useTransition } from 'react';
import { SAUDI_REGIONS } from '@/lib/geography/saudi';
import { SUDAN_STATES } from '@/lib/geography/sudan';
import type { CustomerRate } from '@/modules/delivery-partners/services/customer-rate-policy';
import { saveCustomerRatesAction } from './customer-rates-actions';

export function CustomerRatesEditor({ partnerId, initialRates, country, currency }: { partnerId: string; initialRates: CustomerRate[]; country: string; currency: string }) {
  const [rates, setRates] = useState(initialRates), [pending, start] = useTransition();
  const [message, setMessage] = useState(''), [name, setName] = useState(''), [scope, setScope] = useState<CustomerRate['scope']>('ALL');
  const [state, setState] = useState(''), [cities, setCities] = useState<string[]>([]), [city, setCity] = useState(''), [fee, setFee] = useState('20'), [free, setFree] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const regions = country === 'SA' ? SAUDI_REGIONS : SUDAN_STATES, listId = useId();
  const cls = 'min-h-11 w-full rounded-xl border bg-transparent px-3 py-2 text-sm';
  function edit(r: CustomerRate) { setEditingId(r.id); setName(r.name); setScope(r.scope); setState(r.state); setCities(r.cities); setFee(String(r.fee)); setFree(r.fee === 0); setMessage(''); }
  function save(next: CustomerRate[]) { setMessage(''); start(async () => { const result = await saveCustomerRatesAction(partnerId, next); if (!result.success) setMessage(result.error); else { setRates(next); setMessage('تم حفظ أسعار التوصيل للعميل.'); setEditingId(null); setName(''); setCities([]); setCity(''); } }); }
  return <details className="mt-4 rounded-xl border p-4">
    <summary className="min-h-11 cursor-pointer font-bold">سعر التوصيل للعميل</summary>
    <p className="my-3 text-xs leading-6 text-[var(--muted-foreground)]">حدد ما يدفعه العميل عند إتمام الطلب. يمكنك تقديم توصيل مجاني. رسوم شركة الشحن على المتجر تبقى مستقلة. إضافة تسعيرة لا توسّع تغطية الشركة؛ تُراجع المدن غير الموثقة قبل قبول شحنها. تسعيرة المدن المحددة لها الأولوية، ثم المنطقة، ثم جميع المدن.</p>
    <div className="space-y-2">{rates.map(r => <div key={r.id} className="rounded-xl bg-[var(--muted)] p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{r.name}</strong><strong>{r.fee === 0 ? 'توصيل مجاني' : `${r.fee} ${currency}`}</strong></div><p className="my-2 break-words text-xs">{r.scope === 'ALL' ? 'جميع المدن' : r.scope === 'REGION' ? `جميع مدن ${r.state}` : `${r.state}: ${r.cities.join('، ')}`}</p><div className="flex gap-3"><button type="button" disabled={pending} onClick={() => edit(r)} className="min-h-11 px-2 font-bold underline">تعديل</button><button type="button" disabled={pending} onClick={() => save(rates.filter(x => x.id !== r.id))} className="min-h-11 px-2 text-red-700">حذف</button></div></div>)}</div>
    <div className="mt-4 space-y-3 border-t pt-4">
      <h3 className="font-bold">{editingId ? 'تعديل التسعيرة' : 'إضافة تسعيرة'}</h3>
      <label className="block text-sm">اسم التسعيرة<input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="مثال: توصيل المدن الرئيسية" className={cls} /></label>
      <label className="block text-sm">التغطية<select value={scope} onChange={e => { setScope(e.target.value as CustomerRate['scope']); setCities([]); }} className={cls}><option value="ALL">جميع المدن</option><option value="REGION">جميع مدن منطقة</option><option value="CITIES">مدينة أو أكثر</option></select></label>
      {scope !== 'ALL' && <label className="block text-sm">المنطقة<select value={state} onChange={e => { setState(e.target.value); setCities([]); }} className={cls}><option value="">اختر المنطقة</option>{regions.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}</select></label>}
      {scope === 'CITIES' && <div className="space-y-2"><label className="block text-sm">المدن<input list={listId} value={city} onChange={e => setCity(e.target.value)} maxLength={120} placeholder="اختر مدينة أو اكتب قرية / منطقة نائية" className={cls}/><datalist id={listId}>{regions.find(r => r.name === state)?.cities.map(c => <option key={c.id} value={c.name}/>)}</datalist></label><button type="button" disabled={!city.trim() || !state} className="min-h-11 rounded-xl border px-4 text-sm" onClick={() => { if (!cities.includes(city.trim())) setCities([...cities, city.trim()]); setCity(''); }}>إضافة المدينة</button><div className="flex flex-wrap gap-2">{cities.map(c => <button type="button" key={c} onClick={() => setCities(cities.filter(x => x !== c))} className="min-h-11 rounded-xl bg-[var(--muted)] px-3 text-xs" aria-label={`حذف ${c}`}>{c} ×</button>)}</div></div>}
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={free} onChange={e => setFree(e.target.checked)}/>توصيل مجاني</label>
      {!free && <label className="block text-sm">سعر التوصيل ({currency})<input type="number" inputMode="decimal" min="0" max="999999" step="0.01" value={fee} onChange={e => setFee(e.target.value)} className={cls}/></label>}
      <button type="button" disabled={pending} onClick={() => save([...rates.filter(r => r.id !== editingId), { id: editingId ?? crypto.randomUUID(), name, scope, state: scope === 'ALL' ? '' : state, cities: scope === 'CITIES' ? cities : [], fee: free ? 0 : fee.trim() ? Number(fee) : NaN }])} className="min-h-12 w-full rounded-xl bg-[var(--primary)] px-4 font-bold text-white disabled:opacity-50">{pending ? 'جارٍ الحفظ…' : 'حفظ التسعيرة'}</button>
      {editingId && <button type="button" onClick={() => { setEditingId(null); setName(''); setCities([]); }} className="min-h-11 text-sm underline">إلغاء التعديل</button>}
      {message && <p role="status" className="rounded-xl bg-[var(--muted)] p-3 text-sm leading-6">{message}</p>}
    </div>
  </details>;
}
