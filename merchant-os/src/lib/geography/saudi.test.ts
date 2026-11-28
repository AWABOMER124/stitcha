import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { SAUDI_REGIONS, canonicalSaudiRegion, saudiRegionForCity, saudiRegionsForCity } from './saudi';
import source from './saudi-directory-source.json';
import { orderAddressFields, validateOrderAddress } from '@/lib/addresses/order-address';
describe('SPL published Saudi city directory', () => {
  it('accounts for every source city record and retains legacy IDs across all thirteen regions', () => {
    const cities = SAUDI_REGIONS.flatMap(r => r.cities), sourceIds = cities.flatMap(c => c.sourceCityIds ?? []);
    expect(SAUDI_REGIONS).toHaveLength(13); expect(sourceIds).toHaveLength(source.sourceCityRecords);
    expect(sourceIds).toHaveLength(3077); expect(new Set(sourceIds).size).toBe(3077);
    expect(new Set(cities.map(c => c.id)).size).toBe(cities.length);
    expect(cities.find(c => c.id === 'SA-RIYADH-RUH')?.name).toBe('الرياض');
    expect(canonicalSaudiRegion('منطقة الرياض')).toBe('الرياض');
  });
  it('requires the chosen region to disambiguate repeated city and village names', () => {
    expect(saudiRegionsForCity('القاع').length).toBeGreaterThan(1);
    expect(saudiRegionForCity('القاع')).toBeNull();
    const schema = z.object({ ...orderAddressFields, customerAddress: z.string(), deliveryMethod: z.literal('MERCHANT_DELIVERY') }).superRefine(validateOrderAddress);
    for (const state of saudiRegionsForCity('القاع')) expect(schema.safeParse({ customerState: state, customerCity: 'القاع', customerDistrict: 'حي اختبار', customerAddress: 'عنوان اختبار', deliveryAddressVersion: '3', deliveryMethod: 'MERCHANT_DELIVERY' }).success).toBe(true);
    expect(schema.safeParse({ customerState: 'الرياض', customerCity: 'جدة', customerDistrict: 'حي اختبار', customerAddress: 'عنوان اختبار', deliveryAddressVersion: '3', deliveryMethod: 'MERCHANT_DELIVERY' }).success).toBe(false);
  });
});
