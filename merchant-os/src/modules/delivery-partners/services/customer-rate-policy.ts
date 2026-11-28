import { z } from 'zod';
import { normalizePlace } from '@/lib/geography/regional-coverage';

const rateSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(2).max(80),
  scope: z.enum(['ALL', 'REGION', 'CITIES']),
  state: z.string().trim().max(120).default(''),
  cities: z.array(z.string().trim().min(2).max(120)).max(2000).default([]),
  fee: z.number().finite().min(0).max(999999).refine(v => Math.abs(v * 100 - Math.round(v * 100)) < 0.00001, 'أدخل السعر بمنزلتين عشريتين كحد أقصى.'),
}).superRefine((v, ctx) => {
  if (v.scope !== 'ALL' && !v.state) ctx.addIssue({ code: 'custom', path: ['state'], message: 'اختر المنطقة.' });
  if (v.scope === 'CITIES' && !v.cities.length) ctx.addIssue({ code: 'custom', path: ['cities'], message: 'اختر مدينة واحدة على الأقل.' });
  if (v.scope !== 'CITIES' && v.cities.length) ctx.addIssue({ code: 'custom', path: ['cities'], message: 'اختر المدن فقط مع تسعيرة مدن محددة.' });
});
export const customerRatesSchema = z.array(rateSchema).max(100).superRefine((rates, ctx) => {
  const ids = new Set<string>(), scopes = new Set<string>();
  rates.forEach((r, i) => {
    const keys = r.scope === 'ALL' ? ['ALL'] : r.scope === 'REGION' ? [`REGION:${normalizePlace(r.state)}`]
      : r.cities.map(c => `CITY:${normalizePlace(r.state)}:${normalizePlace(c)}`);
    if (ids.has(r.id) || keys.some(k => scopes.has(k))) ctx.addIssue({ code: 'custom', path: [i], message: 'توجد تسعيرات متداخلة لنفس المدن أو المنطقة. عدّل التسعيرة الموجودة.' });
    ids.add(r.id); keys.forEach(k => scopes.add(k));
  });
});
export type CustomerRate = z.infer<typeof rateSchema>;

/** Specific city overrides region, which overrides all cities. Zero is free. */
export function matchCustomerRate(rates: CustomerRate[], state: string, city: string) {
  const region = normalizePlace(state), town = normalizePlace(city);
  return rates.find(r => r.scope === 'CITIES' && normalizePlace(r.state) === region && r.cities.some(c => normalizePlace(c) === town))
    ?? rates.find(r => r.scope === 'REGION' && normalizePlace(r.state) === region)
    ?? rates.find(r => r.scope === 'ALL');
}
