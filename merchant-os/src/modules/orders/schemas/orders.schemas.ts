import { z } from "zod";
import { orderAddressFields, validateOrderAddress } from "@/lib/addresses/order-address";

// ============================================================================
// Order Schemas
// ============================================================================

/** Schema for order item modifiers */
const orderItemModifierSchema = z.object({
  name: z.string(),
  option: z.string(),
  price: z.number().min(0),
});

/** Schema for order items */
const orderItemSchema = z.object({
  productId: z.string().cuid("Invalid product ID"),
  quantity: z.number().int().positive("Quantity must be at least 1"),
  modifiers: z.array(orderItemModifierSchema).optional(),
  notes: z.string().optional(),
});

/** Schema for creating a new order */
export const createOrderSchema = z
  .object({
    ...orderAddressFields,
    customerId: z.string().cuid().optional(),
    customerName: z.string().min(2).optional(),
    customerPhone: z.string().min(9).optional(),
    items: z.array(orderItemSchema).min(1, "Order must have at least one item"),
    deliveryMethod: z.enum([
      "PICKUP",
      "MERCHANT_DELIVERY",
      "WASLAK_DELIVERY",
      "EXTERNAL_DELIVERY",
    ]),
    paymentMethod: z.enum(["CASH", "CARD", "ONLINE", "WALLET"]),
    notes: z.string().max(500).optional(),
    customerAddress: z.string().trim().max(500).optional(),
    deliveryLat: z.number().min(-90).max(90).optional(),
    deliveryLng: z.number().min(-180).max(180).optional(),
    branchId: z.string().cuid().optional(),
  })
  .refine(
    (data) => data.customerId || (data.customerName && data.customerPhone),
    { message: "Either customerId or customerName+customerPhone is required" },
  )
  .refine((data) => (data.deliveryLat == null) === (data.deliveryLng == null), {
    message: "Delivery latitude and longitude must be provided together",
  }).superRefine(validateOrderAddress);

/** Schema for updating order status */
export const updateOrderStatusSchema = z.object({
  status: z.enum([
    "NEW",
    "ACCEPTED",
    "PREPARING",
    "READY",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
    "REJECTED",
  ]),
  note: z.string().max(500).optional(),
});

export const editOrderSchema = z.object({
  paymentMethod: z.enum(['CASH', 'ONLINE', 'CARD', 'WALLET', 'MANUAL_TRANSFER']).optional(),
  customerState: orderAddressFields.customerState,
  customerCity: z.string().trim().max(120).optional(),
  customerDistrict: z.string().trim().max(120).optional(),
  customerAddressDescription: z.string().trim().max(1000).optional(),
  deliveryLat: z.preprocess(v => v === "" || v == null ? undefined : Number(v), z.number().min(-90).max(90).optional()),
  deliveryLng: z.preprocess(v => v === "" || v == null ? undefined : Number(v), z.number().min(-180).max(180).optional()),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(7).max(32),
  customerAddress: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(500).optional(),
  internalNotes: z.string().trim().max(1000).optional(),
  deliveryFee: z.coerce.number().min(0).max(10_000_000),
}).superRefine((data, context) => validateOrderAddress(data, context)).refine(data => (data.deliveryLat == null) === (data.deliveryLng == null), 'Delivery coordinates must be provided together');

/** Schema for filtering orders */
export const orderFilterSchema = z.object({
  status: z
    .enum([
      "NEW",
      "ACCEPTED",
      "PREPARING",
      "READY",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
      "REJECTED",
    ])
    .optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  search: z.string().optional(),
  page: z.number().int().positive().optional().default(1),
  limit: z.number().int().positive().max(100).optional().default(20),
  sortBy: z.string().optional().default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).optional().default("desc"),
});

// ============================================================================
// Inferred Types
// ============================================================================

export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type EditOrderInput = z.infer<typeof editOrderSchema>;
export type OrderFilterInput = z.infer<typeof orderFilterSchema>;
export type OrderItemInput = z.infer<typeof orderItemSchema>;
