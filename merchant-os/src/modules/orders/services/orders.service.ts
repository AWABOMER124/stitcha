import { stateForCity } from '@/lib/geography/regional-coverage';
import prisma from "@/lib/db/prisma";
import {
  NotFoundError,
  BusinessRuleError,
  ValidationError,
} from "@/lib/errors";
import * as ordersRepo from "../repositories/orders.repository";
import * as customerSubscriptionsService from "@/modules/customer-subscriptions/services/customer-subscriptions.service";
import * as driversService from "@/modules/drivers/services/drivers.service";
import type {
  CreateOrderInput,
  EditOrderInput,
  OrderFilterInput,
} from "../schemas/orders.schemas";
import type { OrderStatus } from "@prisma/client";
import { generateWaslaReference } from "@/lib/utils/wasla-reference";
import { paymentMethodChangeReason } from './payment-method-policy';
import { getMerchantOnlinePaymentStatus } from '@/modules/paymob-payments/market-payments.service';
import { getSalesSettings } from '@/modules/assisted-sales/service';

// ============================================================================
// Orders Service — Business logic
// ============================================================================

/**
 * Valid order status transitions.
 * Key = current status, Value = array of valid next statuses.
 */
const VALID_STATUS_TRANSITIONS: Record<string, OrderStatus[]> = {
  NEW: ["ACCEPTED", "REJECTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
  // Terminal states — no transitions allowed
  DELIVERED: [],
  CANCELLED: [],
  REJECTED: [],
};


/** Get paginated list of orders */
export async function getOrders(merchantId: string, filters: OrderFilterInput) {
  return ordersRepo.findAll(merchantId, filters);
}

/** Get a single order with all relations */
export async function getOrder(merchantId: string, id: string) {
  const order = await ordersRepo.findById(merchantId, id);
  if (!order) throw new NotFoundError("Order", id);
  return order;
}

/**
 * Create a new order.
 * - Validates all products exist and are active
 * - Snapshots product prices at order time
 * - Generates unique order number
 * - Creates order, items, delivery, payment, status history atomically
 */
export async function createOrder(merchantId: string, data: CreateOrderInput) {
  // Resolve customer
  let customerId = data.customerId;

  if (!customerId && data.customerName && data.customerPhone) {
    // Find or create customer
    const existing = await prisma.customer.findFirst({
      where: { merchantId, phone: data.customerPhone },
    });

    if (existing) {
      customerId = existing.id;
    } else {
      const newCustomer = await prisma.customer.create({
        data: {
          merchantId,
          name: data.customerName,
          phone: data.customerPhone,
        },
      });
      customerId = newCustomer.id;
    }
  }

  if (!customerId) {
    throw new ValidationError("Customer is required");
  }

  // Validate and snapshot products
  const productIds = data.items.map((item) => item.productId);
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, merchantId, isActive: true },
  });

  if (products.length !== productIds.length) {
    const foundIds = new Set(products.map((p) => p.id));
    const missing = productIds.filter((id) => !foundIds.has(id));
    throw new ValidationError(
      `Products not found or inactive: ${missing.join(", ")}`,
    );
  }

  // Build order items with price snapshots
  const productMap = new Map(products.map((p) => [p.id, p]));
  let subtotal = 0;

  const orderItems = data.items.map((item) => {
    const product = productMap.get(item.productId)!;
    const unitPrice = Number(product.price);

    // Calculate modifier price additions
    let modifierTotal = 0;
    if (item.modifiers) {
      modifierTotal = item.modifiers.reduce((sum, mod) => sum + mod.price, 0);
    }

    const itemTotal = (unitPrice + modifierTotal) * item.quantity;
    subtotal += itemTotal;

    return {
      productId: item.productId,
      productSnapshot: {
        name: product.name,
        price: unitPrice,
        image: (product.images as string[])?.[0] ?? null,
        sku: product.sku,
      },
      quantity: item.quantity,
      unitPrice: unitPrice + modifierTotal,
      total: itemTotal,
      modifiers: item.modifiers,
      notes: item.notes,
    };
  });

  let deliveryFee = 0;
  if (data.deliveryMethod !== "PICKUP") {
    const merchantRecord = await prisma.merchant.findUnique({
      where: { id: merchantId },
      select: { distributorId: true },
    });
    if (merchantRecord?.distributorId) {
      const zone = await prisma.deliveryZone.findFirst({
        where: { distributorId: merchantRecord.distributorId, isActive: true },
        orderBy: { sortOrder: "asc" },
      });
      if (zone) deliveryFee = Number(zone.baseFee);
    }

    // Waive it for a customer with an active delivery-perk subscription (see
    // customer-subscriptions module). Only meaningful once a customer's
    // per-merchant Customer record is linked to their app CustomerAccount —
    // walk-in customers with no app account never have anything to waive.
    if (deliveryFee > 0) {
      const customer = await prisma.customer.findUnique({
        where: { id: customerId },
        select: { accountId: true },
      });
      if (
        customer?.accountId &&
        (await customerSubscriptionsService.hasActiveDeliveryPerk(
          customer.accountId,
        ))
      ) {
        deliveryFee = 0;
      }
    }
  }
  const total = subtotal + deliveryFee;

  const order = await ordersRepo.create(merchantId, {
    orderNumber: generateWaslaReference(),
    customerId,
    branchId: data.branchId,
    subtotal,
    deliveryFee,
    total,
    deliveryMethod: data.deliveryMethod,
    paymentMethod: data.paymentMethod,
    notes: data.notes,
    customerName: data.customerName,
    customerPhone: data.customerPhone,
    customerAddress: data.customerAddress,
    customerState: data.customerState ?? stateForCity(data.customerCity) ?? undefined,
    customerCity: data.customerCity,
    customerDistrict: data.customerDistrict,
    customerAddressDescription: data.customerAddressDescription,
    customerShortAddress: data.customerShortAddress,
    deliveryLat: data.deliveryLat,
    deliveryLng: data.deliveryLng,
    items: orderItems,
  });

  return order;
}

/**
 * Update order status with transition validation.
 * @throws BusinessRuleError if transition is invalid
 */
export async function updateOrderStatus(
  merchantId: string,
  id: string,
  newStatus: OrderStatus,
  note?: string,
  userId?: string,
  branchId?: string,
  expectedStatus?: OrderStatus,
  guardCarrierState = false,
) {
  const order = await getOrder(merchantId, id);
  if (branchId && order.branchId !== branchId) throw new NotFoundError('Order', id);
  if (expectedStatus && order.status !== expectedStatus) throw new BusinessRuleError('تغير الطلب. حدّث التفاصيل قبل المتابعة.');

  const allowedTransitions = VALID_STATUS_TRANSITIONS[order.status] ?? [];
  if (!allowedTransitions.includes(newStatus)) {
    throw new BusinessRuleError(
      `Cannot transition order from "${order.status}" to "${newStatus}". ` +
        `Allowed transitions: ${allowedTransitions.join(", ") || "none (terminal state)"}`,
    );
  }

  if (
    newStatus === "ACCEPTED" &&
    order.paymentMethod === "MANUAL_TRANSFER" &&
    order.payment?.status !== "COMPLETED"
  ) {
    throw new BusinessRuleError(
      "Transfer receipt must be verified before accepting the order",
    );
  }

  if (newStatus === 'CANCELLED') {
    const shipment = order.platformShipment;
    if (shipment && !['REQUESTED', 'ASSIGNED'].includes(shipment.status)) {
      throw new BusinessRuleError('The delivery shipment can only be cancelled before courier pickup');
    }
  }

  const updated = await ordersRepo.updateStatus(
    merchantId,
    id,
    newStatus,
    note,
    userId,
    order.status,
    branchId,
    guardCarrierState,
  );

  // Hybrid driver assignment: automation's first attempt is the nearest
  // available driver; if that fails (no location data, nobody online), the
  // order is simply left for a human to assign manually from the dispatch
  // board. Only meaningful for the platform's own delivery fleet — a
  // merchant handling its own delivery or an external company has no Driver
  // records to assign.
  if (newStatus === "READY" && order.deliveryMethod === "WASLAK_DELIVERY") {
    try {
      const merchantRecord = await prisma.merchant.findUnique({
        where: { id: merchantId },
        select: { distributorId: true },
      });
      if (merchantRecord?.distributorId) {
        await driversService.autoAssignNearestDriver(
          merchantRecord.distributorId,
          id,
        );
      }
    } catch (err) {
      console.error(
        "[orders] Auto-assign nearest driver failed for order",
        order.orderNumber,
        err,
      );
    }
  }

  return updated;
}

/** Edit operational order details before hand-off to a courier. */
export async function editOrder(
  merchantId: string,
  id: string,
  data: EditOrderInput,
  userId?: string,
) {
  await prisma.$transaction(async (tx) => {
    // Converted offers use quote -> order lock ordering throughout the sales flow.
    await tx.$queryRaw`SELECT id FROM sales_quotes WHERE "orderId" = ${id} AND "merchantId" = ${merchantId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} AND "merchantId" = ${merchantId} FOR UPDATE`;
    const current = await tx.order.findFirst({
      where: { id, merchantId },
      include: {
        platformShipment: { select: { id: true } },
        salesQuote: { select: { id: true } },
        delivery: true,
        payment: { select: { id: true, method: true, status: true, transactionRef: true, paidAt: true, metadata: true, manualProof: { select: { id: true } } } },
      },
    });
    if (!current) throw new NotFoundError("Order", id);
    if (!["NEW", "ACCEPTED", "PREPARING", "READY"].includes(current.status)) {
      throw new BusinessRuleError(
        "Order can no longer be edited after delivery starts",
      );
    }
    const city = data.customerCity === undefined ? current.delivery?.city ?? null : data.customerCity || null;
    const state = data.customerState === undefined ? (data.customerCity !== undefined && city !== current.delivery?.city ? stateForCity(city) : current.delivery?.state ?? stateForCity(city)) : data.customerState || null;
    const district = data.customerDistrict === undefined ? current.delivery?.area ?? null : data.customerDistrict || null;
    const description = data.customerAddressDescription === undefined ? current.delivery?.notes ?? null : data.customerAddressDescription || null;
    const shortAddress = data.customerShortAddress === undefined ? current.delivery?.shortAddress ?? null : data.customerShortAddress || null;
    const address = data.customerAddress || null;
    const geographyChanged = current.customerAddress !== address || (current.delivery?.state ?? stateForCity(current.delivery?.city)) !== state || (current.delivery?.city ?? null) !== city || (current.delivery?.area ?? null) !== district;
    const addressChanged = geographyChanged || (current.delivery?.notes ?? null) !== description || (current.delivery?.shortAddress ?? null) !== shortAddress;
    const lat = data.deliveryLat ?? (geographyChanged ? null : current.delivery?.lat ?? null);
    const lng = data.deliveryLng ?? (geographyChanged ? null : current.delivery?.lng ?? null);
    const coordinatesChanged = (current.delivery?.lat ?? null) !== lat || (current.delivery?.lng ?? null) !== lng;
    const financialChanged = Number(current.deliveryFee) !== data.deliveryFee;
    const paymentMethod = data.paymentMethod ?? current.paymentMethod;
    const methodChanged = paymentMethod !== current.paymentMethod;
    if (methodChanged) {
      if (!['CASH', 'ONLINE'].includes(paymentMethod)) throw new BusinessRuleError('اختر الدفع الإلكتروني أو الدفع عند الاستلام.');
      const attempt = await tx.onlineCheckoutAttempt.findFirst({ where: { merchantId, purpose: 'ORDER', referenceId: id }, select: { id: true } });
      const reason = paymentMethodChangeReason(current, Boolean(attempt));
      if (reason) throw new BusinessRuleError(reason);
      if (paymentMethod === 'ONLINE' && !(await getMerchantOnlinePaymentStatus(merchantId)).ready) throw new BusinessRuleError('الدفع الإلكتروني غير جاهز لهذا المتجر.');
      if (current.salesQuote && paymentMethod === 'CASH' && !(await getSalesSettings(merchantId, tx)).allowCod) throw new BusinessRuleError('الدفع عند الاستلام غير مسموح في إعدادات المبيعات.');
    }
    if (financialChanged && current.paymentLinkToken) throw new BusinessRuleError('قيمة رابط الدفع مثبتة؛ لا يمكن تغيير رسوم الطلب بعد تجهيز الرابط.');
    if (financialChanged && current.salesQuote) throw new BusinessRuleError('قيمة طلب المبيعات الخاصة مثبتة؛ لا يمكن تغيير السعر أو رسوم الشحن بعد إتمام العرض.');
    if (financialChanged && (current.payment?.method === 'ONLINE' || current.payment?.status === 'COMPLETED')) throw new BusinessRuleError('لا يمكن تعديل قيمة طلب بدأ دفعه إلكترونيًا أو اكتمل سداده.');
    if (
      current.platformShipment &&
      (financialChanged || addressChanged || coordinatesChanged)
    ) {
      throw new BusinessRuleError(
        "Address and delivery fee cannot change after a delivery shipment is created",
      );
    }
    const total =
      Number(current.subtotal) -
      Number(current.discount) +
      Number(current.tax) +
      data.deliveryFee;

    await tx.order.update({
      where: { id },
      data: {
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        customerAddress: address,
        notes: data.notes || null,
        internalNotes: data.internalNotes || null,
        deliveryFee: data.deliveryFee,
        total,
        paymentMethod,
        delivery: { upsert: {
          update: { address, shortAddress, state, city, area: district, notes: description, lat, lng, fee: data.deliveryFee },
          create: { type: current.deliveryMethod, address, shortAddress, state, city, area: district, notes: description, lat, lng, fee: data.deliveryFee },
        } },
        ...(current.payment ? { payment: { update: { amount: total, ...(methodChanged ? { method: paymentMethod } : {}) } } } : {}),
      },
    });
    if (methodChanged && current.salesQuote) {
      await tx.salesQuote.update({ where: { id: current.salesQuote.id }, data: { paymentMethod, version: { increment: 1 } } });
      await tx.salesQuoteEvent.create({ data: { quoteId: current.salesQuote.id, actorId: userId, type: 'PAYMENT_METHOD_CHANGED', details: { from: current.paymentMethod, to: paymentMethod, orderId: id } } });
    }
    await tx.orderStatusHistory.create({
      data: {
        orderId: id,
        status: current.status,
        note: methodChanged ? `تعديل طريقة الدفع: ${current.paymentMethod} → ${paymentMethod}` : "Order details edited",
        changedById: userId,
      },
    });
  });
  return getOrder(merchantId, id);
}

/** Get today's order overview stats */
export async function getTodayOverview(merchantId: string) {
  return ordersRepo.getTodayStats(merchantId);
}

/** Orders across every merchant owned by a distributor */
export async function getOrdersForDistributor(
  distributorId: string,
  filters: {
    tab: ordersRepo.DistributorOrderTab;
    search?: string;
    page?: number;
    limit?: number;
  },
) {
  return ordersRepo.findAllForDistributor(distributorId, filters);
}

/** Assign (or clear) the external delivery company handling an order */
export async function assignOrderDeliveryCompany(
  distributorId: string,
  orderId: string,
  deliveryCompanyId: string | null,
) {
  return ordersRepo.assignOrderDeliveryCompany(
    distributorId,
    orderId,
    deliveryCompanyId,
  );
}
