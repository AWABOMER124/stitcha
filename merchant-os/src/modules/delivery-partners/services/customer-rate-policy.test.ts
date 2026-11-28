import { describe, expect, it } from 'vitest';
import { customerRatesSchema, matchCustomerRate } from './customer-rate-policy';
import { shortAddressSchema } from '@/lib/addresses/order-address';

describe('merchant customer delivery prices', () => {
  const rates = customerRatesSchema.parse([
    { id: 'all', name: 'جميع المدن', scope: 'ALL', fee: 25 },
    { id: 'region', name: 'منطقة الرياض', scope: 'REGION', state: 'الرياض', fee: 20 },
    { id: 'cities', name: 'عرض مجاني', scope: 'CITIES', state: 'الرياض', cities: ['الرياض', 'الخرج'], fee: 0 },
  ]);
  it('applies a free multi-city rule before regional and all-city prices', () => {
    expect(matchCustomerRate(rates, 'الرياض', 'الخرج')?.fee).toBe(0);
    expect(matchCustomerRate(rates, 'الرياض', 'الدوادمي')?.fee).toBe(20);
    expect(matchCustomerRate(rates, 'جازان', 'مدينة نائية غير مدرجة')?.fee).toBe(25);
  });
  it('rejects ambiguous duplicate city rules and invalid money', () => {
    expect(customerRatesSchema.safeParse([...rates, { ...rates[2], id: 'another' }]).success).toBe(false);
    for (const fee of [-1, Infinity, NaN, 1.001]) expect(customerRatesSchema.safeParse([{ ...rates[0], fee }]).success).toBe(false);
  });
  it('validates and normalizes a National Address short code without making it mandatory', () => {
    expect(shortAddressSchema.parse(' rysa ١٦٥٤ ')).toBe('RYSA1654');
    expect(shortAddressSchema.parse('')).toBeUndefined();
    expect(shortAddressSchema.safeParse('ORD-1234').success).toBe(false);
  });
});
