import prisma from '@/lib/db/prisma';
import type { OrderStatus, Prisma, DeliveryMethod, PaymentMethod } from '@prisma/client';
import type { OrderFilterInput } from '../schemas/orders.schemas';
import { serializePrismaArray, serializePrismaObject } from '@/lib/serialization';
import { BusinessRuleError, ValidationError } from '@/lib/errors';
import { evaluateMerchantReferralInTransaction } from '@/modules/merchant-referrals/merchant-referrals.service';
import { attachStoreAffiliateAttribution, qualifyStoreAffiliateCommission, voidStoreAffiliateAttribution } from '@/modules/store-affiliates/store-affiliates.service';
import { enqueueJob } from '@/services/jobs/outbox.service';

// ============================================================================
// Orders Repository — Data access layer
// ============================================================================

const orderIncludes = {
  items: { include: { product: true } },
  statusHistory: { orderBy: { createdAt: 'desc' as const } },
  customer: true,
  delivery: true,
  payment: { include: { manualProof: { select: { id: true, paymentId: true, accountLabel: true, transactionRef: true, senderName: true, transferredAt: true, status: true, reviewedAt: true, rejectionReason: true, createdAt: true, updatedAt: true } } } },
  branch: true,
  merchant: { select: { name: true } },
  platformShipment: { select: { status: true } },
};

/** Find an order by ID with all relations */
export async function findById(merchantId: string, id: string) {
  const order = await prisma.order.findFirst({
    where: { id, merchantId },
    include: orderIncludes,
  });
  return serializePrismaObject(order);
}

/** Find an order by order number */
export async function findByOrderNumber(merchantId: string, orderNumber: string) {
  const order = await prisma.order.findFirst({
    where: { merchantId, orderNumber },
    include: orderIncludes,
  });
  return serializePrismaObject(order);
}

/** Find all orders with pagination and filters */
export async function findAll(merchantId: string, filters: OrderFilterInput) {
  const { page = 1, limit = 20, status, dateFrom, dateTo, search, sortBy = 'createdAt', sortOrder = 'desc' } = filters;
  const skip = (page - 1) * limit;

  const where: Prisma.OrderWhereInput = {
    merchantId,
    ...(status && { status }),
    ...(dateFrom || dateTo
      ? {
          createdAt: {
            ...(dateFrom && { gte: dateFrom }),
            ...(dateTo && { lte: dateTo }),
          },
        }
      : {}),
    ...(search && {
      OR: [
        { orderNumber: { contains: search, mode: 'insensitive' as const } },
        { customerName: { contains: search, mode: 'insensitive' as const } },
        { customerPhone: { contains: search } },
      ],
    }),
  };

  const [data, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
      include: {
        items: true,
        customer: true,
        delivery: true,
        payment: { include: { manualProof: { select: { id: true, paymentId: true, accountLabel: true, transactionRef: true, senderName: true, transferredAt: true, status: true, reviewedAt: true, rejectionReason: true, createdAt: true, updatedAt: true } } } },
      },
    }),
    prisma.order.count({ where }),
  ]);

  return {
    data: serializePrismaArray(data),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/** Create a full order with items, delivery, payment, and status history */
export async function create(
  merchantId: string,
  data: {
    orderNumber: string;
    requestedShippingPartnerId?: string;
    customerId: string;
    branchId?: string;
    subtotal: number;
    deliveryFee: number;
    total: number;
    currency?: string;
    deliveryMethod: string;
    paymentMethod: string;
    notes?: string;
    customerName?: string;
    customerPhone?: string;
    customerAddress?: string;
    customerState?: string;
    customerCity?: string;
    customerDistrict?: string;
    customerAddressDescription?: string;
    customerShortAddress?: string;
    deliveryLat?: number;
    deliveryLng?: number;
    items: {
      productId: string;
      productSnapshot: object;
      quantity: number;
      unitPrice: number;
      total: number;
      modifiers?: object;
      notes?: string;
    }[];
    manualPayment?: {
      merchantPaymentAccountId: string;
      channel: 'BANKAK' | 'MYCASHY' | 'OTHER';
      accountLabel: string;
      accountNumber: string;
      transactionRef: string;
      senderName?: string;
      transferredAt?: Date;
      proofStorageKey: string;
      proofMimeType: string;
      proofSize: number;
      proofSha256: string;
    };
    affiliateToken?: string;
  },
  db?: Prisma.TransactionClient,
) {
  const run = async (tx: Prisma.TransactionClient) => {
    const customer = await tx.customer.findFirst({
      where: { id: data.customerId, merchantId },
      select: { id: true },
    });
    if (!customer) throw new ValidationError('Customer does not belong to this merchant');

    const trackedInventory = await tx.inventoryItem.findMany({
      where: {
        merchantId,
        trackInventory: true,
        productId: { in: data.items.map((item) => item.productId) },
      },
      select: { id: true, productId: true },
    });
    const inventoryByProduct = new Map(trackedInventory.map((item) => [item.productId, item]));

    for (const item of data.items) {
      const inventory = inventoryByProduct.get(item.productId);
      if (!inventory) continue;

      const result = await tx.inventoryItem.updateMany({
        where: { id: inventory.id, quantity: { gte: item.quantity } },
        data: { quantity: { decrement: item.quantity } },
      });
      if (result.count !== 1) {
        const snapshot = item.productSnapshot as { name?: string };
        throw new BusinessRuleError(`Insufficient stock for ${snapshot.name ?? item.productId}`);
      }

      const updatedInventory = await tx.inventoryItem.findUniqueOrThrow({
        where: { id: inventory.id },
        select: { quantity: true },
      });
      await tx.stockMovement.create({
        data: {
          inventoryItemId: inventory.id,
          type: 'SALE',
          quantity: -item.quantity,
          previousQuantity: updatedInventory.quantity + item.quantity,
          newQuantity: updatedInventory.quantity,
          reason: 'Order placed',
          reference: data.orderNumber,
        },
      });
    }

    const createdOrder = await tx.order.create({
      data: {
        merchantId,
        orderNumber: data.orderNumber,
        requestedShippingPartnerId: data.requestedShippingPartnerId,
        customerId: data.customerId,
        branchId: data.branchId,
        subtotal: data.subtotal,
        deliveryFee: data.deliveryFee,
        discount: 0,
        tax: 0,
        total: data.total,
        deliveryMethod: data.deliveryMethod as Prisma.EnumDeliveryMethodFieldUpdateOperationsInput['set'],
        paymentMethod: data.paymentMethod as Prisma.EnumPaymentMethodFieldUpdateOperationsInput['set'],
        notes: data.notes,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        customerAddress: data.customerAddress,
        items: {
          create: data.items.map((item) => ({
            productId: item.productId,
            productSnapshot: item.productSnapshot as Prisma.InputJsonValue,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            total: item.total,
            modifiers: item.modifiers as Prisma.InputJsonValue ?? undefined,
            notes: item.notes,
          })),
        },
        statusHistory: { create: { status: 'NEW', note: 'Order created' } },
        delivery: {
          create: {
            type: data.deliveryMethod as DeliveryMethod,
            address: data.customerAddress,
            state: data.customerState,
            city: data.customerCity,
            area: data.customerDistrict,
            notes: data.customerAddressDescription,
            shortAddress: data.customerShortAddress,
            lat: data.deliveryLat,
            lng: data.deliveryLng,
            fee: data.deliveryFee,
          },
        },
        payment: {
          create: {
            method: data.paymentMethod as PaymentMethod,
            amount: data.total,
            transactionRef: data.manualPayment?.transactionRef,
            metadata: data.manualPayment ? {
              channel: data.manualPayment.channel,
              accountLabel: data.manualPayment.accountLabel,
              accountNumber: data.manualPayment.accountNumber,
            } : undefined,
            manualProof: data.manualPayment ? {
              create: {
                merchantId,
                merchantPaymentAccountId: data.manualPayment.merchantPaymentAccountId,
                channel: data.manualPayment.channel,
                accountLabel: data.manualPayment.accountLabel,
                accountNumber: data.manualPayment.accountNumber,
                transactionRef: data.manualPayment.transactionRef,
                senderName: data.manualPayment.senderName,
                transferredAt: data.manualPayment.transferredAt,
                proofStorageKey: data.manualPayment.proofStorageKey,
                proofMimeType: data.manualPayment.proofMimeType,
                proofSize: data.manualPayment.proofSize,
                proofSha256: data.manualPayment.proofSha256,
              },
            } : undefined,
          },
        },
      },
      include: orderIncludes,
    });

    await attachStoreAffiliateAttribution(tx, {
      merchantId,
      orderId: createdOrder.id,
      token: data.affiliateToken,
    });

    await tx.customer.update({
      where: { id: data.customerId },
      data: {
        totalOrders: { increment: 1 },
        totalSpent: { increment: data.subtotal },
        lastOrderAt: new Date(),
      },
    });

    await tx.notificationLog.create({
      data: {
        merchantId,
        type: 'NEW_ORDER',
        channel: 'IN_APP',
        recipient: merchantId,
        title: 'طلب جديد',
        body: `طلب ${createdOrder.orderNumber} بقيمة ${data.total.toLocaleString()} ${data.currency ?? 'SDG'}`,
        metadata: { kind: 'ORDER', orderId: createdOrder.id },
        idempotencyKey: `order:new:${createdOrder.id}`,
      },
    });

    return createdOrder;
  };
  const order = db ? await run(db) : await prisma.$transaction(run);
  return serializePrismaObject(order);
}

/** Update order status and add history entry */
export async function updateStatus(
  merchantId: string,
  id: string,
  status: OrderStatus,
  note?: string,
  changedById?: string,
  expectedStatus?: OrderStatus,
  branchId?: string,
  guardCarrierState = false,
) {
  return prisma.$transaction(async (tx) => {
    if (guardCarrierState && ['OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REJECTED'].includes(status)) {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} AND "merchantId" = ${merchantId} FOR UPDATE`;
      if (await tx.platformShipment.findUnique({ where: { orderId: id }, select: { id: true } })) throw new BusinessRuleError('حالة الشحنة تديرها شركة الشحن. حدّث التفاصيل أو تواصل مع الدعم.');
    }
    // Assisted orders cannot enter preparation before provider-confirmed payment.
    // Keep cancellation available; a late payment is reconciled by the gateway flow.
    if (!['NEW', 'CANCELLED', 'REJECTED'].includes(status)) {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} AND "merchantId" = ${merchantId} FOR UPDATE`;
      const sale = await tx.salesQuote.findFirst({ where: { orderId: id, merchantId }, select: { id: true } });
      if (sale) {
        const payment = await tx.payment.findUnique({ where: { orderId: id } });
        if (payment?.method === 'ONLINE' && payment.status !== 'COMPLETED') throw new BusinessRuleError('الطلب بانتظار تأكيد الدفع الإلكتروني.');
      }
    }
    const result = await tx.order.updateMany({
      where: { id, merchantId, ...(expectedStatus && { status: expectedStatus }), ...(branchId ? { branchId } : {}) },
      data: {
        status,
        ...(status === 'DELIVERED' && { completedAt: new Date() }),
      },
    });
    if (result.count !== 1) {
      throw new BusinessRuleError('Order status changed concurrently; reload and try again');
    }

    await tx.orderStatusHistory.create({
      data: {
        orderId: id,
        status,
        note,
        changedById,
      },
    });

    if (status === 'CANCELLED' || status === 'REJECTED') {
      const shipment = await tx.platformShipment.findUnique({ where: { orderId: id }, select: { id: true, status: true } });
      if (shipment && ['REQUESTED', 'ASSIGNED'].includes(shipment.status)) {
        await tx.platformShipment.update({
          where: { id: shipment.id },
          data: { status: 'CANCELLED', events: { create: { status: 'CANCELLED', actorType: 'MERCHANT', actorId: changedById, note: note ?? 'Order cancelled by merchant' } } },
        });
        await enqueueJob({ topic: 'delivery.partner.cancel', payload: { shipmentId: shipment.id }, idempotencyKey: `delivery:cancel:${shipment.id}`, maxAttempts: 8 }, tx);
      }
      await voidStoreAffiliateAttribution(tx, id, status === 'CANCELLED' ? 'ORDER_CANCELLED' : 'ORDER_REJECTED');
      const orderItems = await tx.orderItem.findMany({
        where: { orderId: id, productId: { not: null } },
        select: { productId: true, quantity: true },
      });
      const productIds = orderItems.flatMap((item) => item.productId ? [item.productId] : []);
      const trackedInventory = await tx.inventoryItem.findMany({
        where: { merchantId, trackInventory: true, productId: { in: productIds } },
        select: { id: true, productId: true },
      });
      const inventoryByProduct = new Map(trackedInventory.map((item) => [item.productId, item]));

      for (const item of orderItems) {
        if (!item.productId) continue;
        const inventory = inventoryByProduct.get(item.productId);
        if (!inventory) continue;
        const updated = await tx.inventoryItem.update({
          where: { id: inventory.id },
          data: { quantity: { increment: item.quantity } },
          select: { quantity: true },
        });
        await tx.stockMovement.create({
          data: {
            inventoryItemId: inventory.id,
            type: 'RETURN',
            quantity: item.quantity,
            previousQuantity: updated.quantity - item.quantity,
            newQuantity: updated.quantity,
            reason: 'Order cancelled',
            reference: id,
          },
        });
      }
    }

    if (status === 'DELIVERED') {
      await evaluateMerchantReferralInTransaction(tx, merchantId);
      await qualifyStoreAffiliateCommission(tx, id);
    }

    const order = await tx.order.findUniqueOrThrow({ where: { id } });
    return serializePrismaObject(order);
  });
}

/** Count orders with optional filters */
export async function count(merchantId: string, filters?: Partial<OrderFilterInput>): Promise<number> {
  const where: Prisma.OrderWhereInput = {
    merchantId,
    ...(filters?.status && { status: filters.status }),
  };
  return prisma.order.count({ where });
}

/** Get today's order statistics */
export async function getTodayStats(merchantId: string) {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  const where: Prisma.OrderWhereInput = {
    merchantId,
    createdAt: { gte: startOfDay, lte: endOfDay },
  };

  const [totalOrders, revenue, pending] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.aggregate({
      where: { ...where, status: { not: 'CANCELLED' } },
      _sum: { total: true },
    }),
    prisma.order.count({
      where: { ...where, status: { in: ['NEW', 'ACCEPTED', 'PREPARING'] } },
    }),
  ]);

  return {
    totalOrders,
    revenue: Number(revenue._sum.total ?? 0),
    pendingOrders: pending,
  };
}

const ACTIVE_STATUSES: OrderStatus[] = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'];
const ARCHIVED_STATUSES: OrderStatus[] = ['DELIVERED', 'CANCELLED', 'REJECTED'];

export type DistributorOrderTab = 'active' | 'archived' | 'all';

/** Orders across every merchant owned by a distributor — the "طلبيات" registry, distinct from per-merchant order lists. */
export async function findAllForDistributor(
  distributorId: string,
  filters: { tab: DistributorOrderTab; search?: string; page?: number; limit?: number },
) {
  const { tab, search, page = 1, limit = 20 } = filters;
  const skip = (page - 1) * limit;

  const where: Prisma.OrderWhereInput = {
    merchant: { distributorId },
    ...(tab === 'active' && { status: { in: ACTIVE_STATUSES } }),
    ...(tab === 'archived' && { status: { in: ARCHIVED_STATUSES } }),
    ...(search && {
      OR: [
        { orderNumber: { contains: search, mode: 'insensitive' as const } },
        { customerName: { contains: search, mode: 'insensitive' as const } },
        { customerPhone: { contains: search } },
      ],
    }),
  };

  const [data, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        merchant: { select: { id: true, name: true } },
        delivery: { include: { deliveryCompany: { select: { id: true, name: true } } } },
      },
    }),
    prisma.order.count({ where }),
  ]);

  return {
    data: serializePrismaArray(data),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/** Assign (or clear) which external delivery company handles a specific order, scoped to the calling distributor. */
export async function assignOrderDeliveryCompany(
  distributorId: string,
  orderId: string,
  deliveryCompanyId: string | null,
) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, merchant: { distributorId } },
    select: { id: true },
  });
  if (!order) throw new Error('Order not found');

  if (deliveryCompanyId) {
    const company = await prisma.deliveryCompany.findFirst({ where: { id: deliveryCompanyId, distributorId } });
    if (!company) throw new Error('Delivery company not found');
  }

  const delivery = await prisma.delivery.upsert({
    where: { orderId },
    create: { orderId, type: 'EXTERNAL_DELIVERY', deliveryCompanyId },
    update: { deliveryCompanyId },
  });
  return serializePrismaObject(delivery);
}
