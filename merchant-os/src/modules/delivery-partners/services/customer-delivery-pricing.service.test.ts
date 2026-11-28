import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({ merchant: { findUniqueOrThrow: vi.fn() }, merchantDeliveryPartner: { count: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() } }));
vi.mock('@/lib/db/prisma', () => ({ default: db }));
import { customerDeliveryOptions, resolveCustomerDelivery, saveCustomerRates } from './customer-delivery-pricing.service';
const address = { state: 'الرياض', city: 'الرياض', district: 'النرجس' };
const rates = [{ id: 'all', name: 'جميع المدن', scope: 'ALL', fee: 12 }];
const connection = { merchantId: 'merchant-a', partnerId: 'carrier-a', providerSyncStatus: 'READY', scopes: ['shipping.read_write'], customerRates: rates,
  partner: { name: 'الشركة', supportsCod: true, providerConfig: { integrationMode: 'APP_V1', outboundWebhookUrl: 'https://api-psl.qiad.cloud/api/method/qiad_logistics.wassla_webhooks.receive' }, serviceAreas: [{ state: 'الرياض', allCities: true, allDistricts: true }] } };
beforeEach(() => {
  vi.clearAllMocks(); db.merchant.findUniqueOrThrow.mockResolvedValue({ subscriptionMarket: 'SA', currency: 'SAR' });
  db.merchantDeliveryPartner.count.mockResolvedValue(1); db.merchantDeliveryPartner.findMany.mockResolvedValue([connection]); db.merchantDeliveryPartner.updateMany.mockResolvedValue({ count: 1 });
});
describe('customer shipping quote authority', () => {
  it('recalculates the chosen company price and refuses a stale or forged amount', async () => {
    await expect(resolveCustomerDelivery('merchant-a', { ...address, deliveryPartnerId: 'carrier-a', expectedDeliveryFee: 0 })).rejects.toThrow('تغير سعر');
    expect(await resolveCustomerDelivery('merchant-a', { ...address, deliveryPartnerId: 'carrier-a', expectedDeliveryFee: 12 })).toEqual({ fee: 12, partnerId: 'carrier-a' });
    expect(db.merchantDeliveryPartner.findMany.mock.calls[0][0].where).toMatchObject({ merchantId: 'merchant-a', isActive: true, revokedAt: null });
  });
  it('blocks another merchant company, missing coverage, failed sync and malformed saved rates', async () => {
    await expect(resolveCustomerDelivery('merchant-a', { ...address, deliveryPartnerId: 'other-company' })).rejects.toThrow('لا تتوفر');
    for (const row of [{ ...connection, scopes: [] }, { ...connection, providerSyncStatus: 'FAILED' }, { ...connection, customerRates: {} }, { ...connection, partner: { ...connection.partner, serviceAreas: [] } }]) {
      db.merchantDeliveryPartner.findMany.mockResolvedValue([row]);
      expect(await customerDeliveryOptions('merchant-a', address)).toEqual([]);
      await expect(resolveCustomerDelivery('merchant-a', address)).rejects.toThrow('لا تتوفر');
    }
  });
  it('does not offer a payable Saudi carrier quote for an unverified locality outside the published directory', async () => {
    expect(await customerDeliveryOptions('merchant-a', { ...address, city: 'موقع غير موثق في الدليل' })).toEqual([]);
    await expect(resolveCustomerDelivery('merchant-a', { ...address, city: 'موقع غير موثق في الدليل' })).rejects.toThrow('لا تتوفر');
  });
  it('keeps pickup and unconfigured own delivery free while enforcing configured free rates', async () => {
    expect(await resolveCustomerDelivery('merchant-a', { deliveryMethod: 'PICKUP' })).toEqual({ fee: 0, partnerId: undefined });
    db.merchantDeliveryPartner.count.mockResolvedValue(0);
    expect(await resolveCustomerDelivery('merchant-a', address)).toEqual({ fee: 0, partnerId: undefined });
    db.merchantDeliveryPartner.count.mockResolvedValue(1);
    db.merchantDeliveryPartner.findMany.mockResolvedValue([{ ...connection, customerRates: [{ ...rates[0], fee: 0 }] }]);
    expect(await resolveCustomerDelivery('merchant-a', { ...address, expectedDeliveryFee: 0 })).toEqual({ fee: 0, partnerId: 'carrier-a' });
  });
  it('updates rates only inside the authenticated merchant active installation', async () => {
    await saveCustomerRates('merchant-a', 'carrier-a', rates);
    expect(db.merchantDeliveryPartner.updateMany.mock.calls[0][0].where).toEqual({ merchantId: 'merchant-a', partnerId: 'carrier-a', isActive: true, revokedAt: null });
    db.merchantDeliveryPartner.updateMany.mockResolvedValue({ count: 0 });
    await expect(saveCustomerRates('merchant-b', 'carrier-a', rates)).rejects.toThrow('فعّل');
  });
});
