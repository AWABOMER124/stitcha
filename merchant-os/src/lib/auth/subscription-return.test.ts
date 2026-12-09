import { describe, expect, it } from 'vitest';
import { subscriptionOfferReturnPath } from './subscription-return';
describe('private offer login return', () => {
  it('returns an owner to the exact private offer route', () => {
    const path = '/subscription/offer/'+'a'.repeat(43);
    expect(subscriptionOfferReturnPath(path,'MERCHANT_OWNER')).toBe(path);
    expect(subscriptionOfferReturnPath(path,'MERCHANT_ADMIN')).toBe(path);
    expect(subscriptionOfferReturnPath(path,'CASHIER')).toBeNull();
    expect(subscriptionOfferReturnPath(path,'PLATFORM_OWNER')).toBeNull();
  });
  it.each([null,'https://evil.example','//evil.example','/admin','/subscription/offer/short','/subscription/offer/'+'a'.repeat(43)+'?next=https://evil.example'])('rejects unrelated or unsafe redirects: %s', value => {
    expect(subscriptionOfferReturnPath(value,'MERCHANT_OWNER')).toBeNull();
  });
});
