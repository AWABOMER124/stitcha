import { describe, expect, it } from 'vitest';
import { paymentMethodChangeReason, checkoutStarted } from './payment-method-policy';
const order = { status: 'NEW', paymentMethod: 'ONLINE', payment: { status: 'PENDING', method: 'ONLINE' } };
describe('payment method changes', () => {
  it('allows a new unpaid order before any provider operation', () => { expect(paymentMethodChangeReason(order)).toBeNull();expect(paymentMethodChangeReason({ ...order, paymentMethod: 'CASH', payment: { ...order.payment, method: 'CASH' } })).toBeNull(); });
  it.each(['ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'CANCELLED', 'DELIVERED'])('blocks %s orders', status => { expect(paymentMethodChangeReason({ ...order, status })).not.toBeNull(); });
  it.each(['COMPLETED', 'REFUNDED', 'FAILED'])('blocks %s payments', status => { expect(paymentMethodChangeReason({ ...order, payment: { ...order.payment, status } })).not.toBeNull(); });
  it('blocks carrier and gateway references even when payment is pending', () => {
    expect(paymentMethodChangeReason(order, true)).not.toBeNull();
    expect(paymentMethodChangeReason({ ...order, platformShipment: { id: 'shipment' } })).not.toBeNull();
    expect(paymentMethodChangeReason({ ...order, delivery: { providerReference: 'carrier' } })).not.toBeNull();
    expect(paymentMethodChangeReason({ ...order, payment: { ...order.payment, transactionRef: 'session' } })).not.toBeNull();
    expect(paymentMethodChangeReason({ ...order, payment: { ...order.payment, metadata: { onlineCheckoutStartedAt: 'now' } } })).not.toBeNull();
    expect(paymentMethodChangeReason({ ...order, payment: { ...order.payment, manualProof: { id: 'proof' } } })).not.toBeNull();
  });
  it('does not treat unrelated metadata as a checkout attempt', () => { expect(checkoutStarted(null)).toBe(false);expect(checkoutStarted({ note: 'delivery' })).toBe(false);expect(checkoutStarted({ checkoutSessionId: 'session' })).toBe(true); });
});
