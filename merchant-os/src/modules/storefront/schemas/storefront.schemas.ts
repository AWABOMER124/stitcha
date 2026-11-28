import { z } from 'zod';
import { orderAddressFields, validateOrderAddress } from '@/lib/addresses/order-address';

/** Public storefront checkout schema */
export const placeOrderSchema = z.object({
  ...orderAddressFields,
  deliveryPartnerId: z.string().min(1).max(100).optional(),
  expectedDeliveryFee: z.number().finite().min(0).max(999999).optional(),
  expectedTotal: z.number().finite().min(0).max(99999999.99).optional(),
  customerName: z.string().trim().min(2, 'Name is required').max(120),
  // Storefront customers can use any international number. Registration and
  // checkout must not impose a Sudan-only length assumption.
  customerPhone: z.string().trim().min(7, 'Valid phone is required').max(32),
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.number().int().min(1),
  })).min(1, 'At least one item is required'),
  deliveryMethod: z.enum(['PICKUP', 'MERCHANT_DELIVERY']).default('PICKUP'),
  customerAddress: z.string().trim().max(500).optional(),
  deliveryLat: z.number().min(-90).max(90).optional(),
  deliveryLng: z.number().min(-180).max(180).optional(),
  notes: z.string().optional(),
  paymentMethod: z.enum(['CASH', 'MANUAL_TRANSFER', 'ONLINE']).default('CASH'),
  paymentAccountId: z.string().optional(),
  transactionRef: z.string().trim().min(4).max(100).optional(),
  senderName: z.string().trim().max(120).optional(),
  transferredAt: z.coerce.date().optional(),
}).superRefine((data, context) => {
  validateOrderAddress(data, context);
  if (data.paymentMethod === 'MANUAL_TRANSFER' && (!data.paymentAccountId || !data.transactionRef)) {
    context.addIssue({ code: 'custom', message: 'Payment account and transaction reference are required' });
  }
  if (data.transferredAt && data.transferredAt.getTime() > Date.now() + 10 * 60_000) {
    context.addIssue({ code: 'custom', message: 'Transfer date cannot be in the future', path: ['transferredAt'] });
  }
  if ((data.deliveryLat == null) !== (data.deliveryLng == null)) {
    context.addIssue({ code: 'custom', message: 'Delivery latitude and longitude must be provided together', path: ['deliveryLat'] });
  }
});

export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
