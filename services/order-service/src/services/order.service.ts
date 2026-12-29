import { Order, OrderStatus, Prisma } from '@prisma/client';
import { env } from '../config/env';
import { PaymentEvent, RefundEvent } from '../schemas/order.schema';
import { OrderItemInput } from '../types/order.types';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import prisma from '../utils/prisma';
import { quoteProducts, releaseStock, reserveStock } from './product.client';

export const ORDER_CURRENCY = 'NGN';

const MAX_TOTAL = new Prisma.Decimal('99999999.99');
const JOB_BATCH_SIZE = 100;

/** Status changes an administrator may make. */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['PAID', 'CANCELLED'],
  PAID: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

/** Combines repeated products, so that stock is checked against the real total. */
const mergeItems = (items: OrderItemInput[]): OrderItemInput[] => {
  const quantities = new Map<string, number>();
  for (const { productId, quantity } of items) {
    quantities.set(productId, (quantities.get(productId) ?? 0) + quantity);
  }
  return [...quantities].map(([productId, quantity]) => ({ productId, quantity }));
};

export class OrderService {
  async createOrder(userId: string, requested: OrderItemInput[]) {
    const items = mergeItems(requested);
    const products = new Map((await quoteProducts(items.map((i) => i.productId))).map((p) => [p.id, p]));

    let totalAmount = new Prisma.Decimal(0);
    const lines = items.map(({ productId, quantity }) => {
      const product = products.get(productId);
      if (!product) throw new AppError(400, `Product ${productId} is not available`, 'PRODUCT_UNAVAILABLE');
      const price = new Prisma.Decimal(product.price);
      totalAmount = totalAmount.add(price.mul(quantity));
      return { productId, quantity, price };
    });
    if (totalAmount.gt(MAX_TOTAL)) throw new AppError(400, 'Order total is too large');

    // The order is saved before stock is taken. If this process dies in between,
    // the maintenance job cancels the order and releases whatever was reserved.
    const order = await prisma.order.create({
      data: { userId, totalAmount, items: { create: lines } },
      include: { items: true },
    });

    try {
      await reserveStock(order.id, items);
    } catch (err) {
      if (err instanceof AppError) {
        await prisma.order.delete({ where: { id: order.id } });
        throw err;
      }
      logger.error({ err, orderId: order.id }, 'stock reservation outcome unknown');
      await this.transition(order, 'CANCELLED');
      throw new AppError(503, 'Could not reserve stock, please try again');
    }

    return order;
  }

  async getOrders(userId: string, page: number, limit: number) {
    const where = { userId };
    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: { items: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.order.count({ where }),
    ]);
    return { orders, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async getOrderById(orderId: string, userId: string) {
    const order = await prisma.order.findFirst({ where: { id: orderId, userId }, include: { items: true } });
    if (!order) throw new AppError(404, 'Order not found');
    return order;
  }

  /** What the payment service needs in order to charge the right amount to the right user. */
  async getPaymentDetails(orderId: string) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new AppError(404, 'Order not found');
    return {
      id: order.id,
      userId: order.userId,
      status: order.status,
      paymentReference: order.paymentReference,
      totalAmount: order.totalAmount.toFixed(2),
      currency: ORDER_CURRENCY,
    };
  }

  /** Cancels a user's own unpaid order. */
  async cancelOrder(orderId: string, userId: string) {
    const order = await this.getOrderById(orderId, userId);
    if (order.status !== 'PENDING' || !(await this.transition(order, 'CANCELLED'))) {
      throw new AppError(400, 'Only pending orders can be cancelled');
    }
    await this.releaseOrderStock(orderId);
  }

  /** Administrator status change. */
  async updateOrderStatus(orderId: string, status: OrderStatus) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new AppError(404, 'Order not found');

    if (order.status !== status) {
      if (!TRANSITIONS[order.status].includes(status)) {
        throw new AppError(409, `Cannot change an order from ${order.status} to ${status}`);
      }
      if (!(await this.transition(order, status))) {
        throw new AppError(409, 'The order was changed by someone else, please try again');
      }
      if (status === 'CANCELLED') await this.releaseOrderStock(orderId);
    }
    return prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
  }

  /** Changes the status only if nobody else changed it since `order` was read. */
  private async transition(order: Order, status: OrderStatus): Promise<boolean> {
    const changed = await prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: order.id, status: order.status },
        data: { status },
      });
      if (count === 1 && status === 'CANCELLED' && order.paymentReference) {
        await tx.paymentIssue.createMany({
          data: {
            orderId: order.id,
            reference: order.paymentReference,
            amount: order.totalAmount,
            currency: ORDER_CURRENCY,
            reason: 'PAID_ORDER_CANCELLED',
          },
          skipDuplicates: true,
        });
      }
      return count === 1;
    });
    return changed;
  }

  /**
   * Applies a successful payment. Repeated events have no further effect. Money that
   * cannot be applied is recorded for a refund, never dropped.
   */
  async applyPayment(event: PaymentEvent & { orderId: string }) {
    const { orderId, reference, currency } = event;
    const amount = new Prisma.Decimal(event.amount);

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    let reason: string;
    if (!order) {
      reason = 'ORDER_NOT_FOUND';
    } else if (order.paymentReference === reference) {
      return;
    } else if (currency !== ORDER_CURRENCY || amount.lt(order.totalAmount)) {
      reason = 'AMOUNT_MISMATCH';
    } else {
      const { count } = await prisma.order.updateMany({
        where: { id: orderId, status: 'PENDING' },
        data: { status: 'PAID', paymentReference: reference },
      });
      if (count === 1) {
        logger.info({ orderId, reference }, 'order paid');
        return;
      }
      const latest = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      if (latest.paymentReference === reference) return;
      reason = `ORDER_${latest.status}`;
    }

    await prisma.paymentIssue.createMany({
      data: { orderId, reference, amount, currency, reason },
      skipDuplicates: true,
    });
    logger.error({ orderId, reference, reason }, 'payment could not be applied and needs a refund');
  }

  async listPaymentIssues(status: 'open' | 'resolved' | 'all', page: number, limit: number) {
    const where = status === 'all' ? {} : { resolvedAt: status === 'open' ? null : { not: null } };
    const [issues, total] = await Promise.all([
      prisma.paymentIssue.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.paymentIssue.count({ where }),
    ]);
    return { issues, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  /**
   * Closes the issue of a payment that was refunded. If this event overtakes the
   * payment's own event, a closed issue is stored so that no open one appears later.
   */
  async resolvePaymentIssue({ reference, orderId, amount, currency }: RefundEvent) {
    if (!orderId) return;
    await prisma.paymentIssue.upsert({
      where: { reference },
      create: { reference, orderId, amount, currency, reason: 'REFUNDED', resolvedAt: new Date() },
      update: { resolvedAt: new Date() },
    });
  }

  /** Tries now; if it fails, the maintenance job tries again. */
  private async releaseOrderStock(orderId: string) {
    try {
      await releaseStock(orderId);
      await prisma.order.update({ where: { id: orderId }, data: { stockReleasedAt: new Date() } });
    } catch (err) {
      logger.warn({ err, orderId }, 'stock release failed, it will be retried');
    }
  }

  /** Cancels unpaid orders that are too old and releases stock held by cancelled orders. */
  async runMaintenance() {
    const cutoff = new Date(Date.now() - env.ORDER_PAYMENT_TTL_MINUTES * 60 * 1000);
    const expired = await prisma.order.findMany({
      where: { status: 'PENDING', createdAt: { lt: cutoff } },
      take: JOB_BATCH_SIZE,
    });
    for (const order of expired) await this.transition(order, 'CANCELLED');

    const unreleased = await prisma.order.findMany({
      where: { status: 'CANCELLED', stockReleasedAt: null },
      orderBy: { updatedAt: 'asc' },
      select: { id: true },
      take: JOB_BATCH_SIZE,
    });
    for (const { id } of unreleased) await this.releaseOrderStock(id);
  }
}
