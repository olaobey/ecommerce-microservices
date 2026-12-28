import prisma from '../utils/prisma';
import { AppError } from '../utils/errors';
import { cache } from '../utils/redis';

export interface ReservationItem {
  productId: string;
  quantity: number;
}

const invalidate = (items: ReservationItem[]) =>
  cache.del('products:all', ...items.map((item) => `product:${item.productId}`));

// Every transaction locks products in the same order, which prevents deadlocks.
const inLockOrder = (items: ReservationItem[]) =>
  [...items].sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));

export class InventoryService {
  /** Current names and prices of active products, read from the database rather than the cache. */
  async quote(productIds: string[]) {
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, isActive: true },
      select: { id: true, name: true, price: true },
    });
    return products.map((product) => ({ ...product, price: product.price.toFixed(2) }));
  }

  /** Takes stock for an order, all items or none. Repeating the call has no further effect. */
  async reserve(orderId: string, items: ReservationItem[]) {
    await prisma.$transaction(async (tx) => {
      // The primary key serialises concurrent reserve and release calls for one order
      const { count } = await tx.stockReservation.createMany({
        data: { orderId, items: items as any },
        skipDuplicates: true,
      });
      if (count === 0) {
        const existing = await tx.stockReservation.findUniqueOrThrow({ where: { orderId } });
        if (existing.status === 'RELEASED') {
          throw new AppError(409, 'The order was already cancelled', 'ORDER_RELEASED');
        }
        return;
      }

      for (const { productId, quantity } of inLockOrder(items)) {
        const updated = await tx.product.updateMany({
          where: { id: productId, isActive: true, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } },
        });
        if (updated.count === 0) {
          const product = await tx.product.findUnique({ where: { id: productId }, select: { name: true } });
          throw new AppError(409, `Insufficient stock for ${product?.name ?? productId}`, 'INSUFFICIENT_STOCK');
        }
      }
    });
    await invalidate(items);
  }

  /** Returns an order's stock. Safe to repeat, and safe to call if nothing was reserved. */
  async release(orderId: string) {
    const items = await prisma.$transaction(async (tx) => {
      const created = await tx.stockReservation.createMany({
        data: { orderId, status: 'RELEASED', items: [] },
        skipDuplicates: true,
      });
      if (created.count === 1) return [];

      const { count } = await tx.stockReservation.updateMany({
        where: { orderId, status: 'RESERVED' },
        data: { status: 'RELEASED' },
      });
      if (count === 0) return [];

      const reservation = await tx.stockReservation.findUniqueOrThrow({ where: { orderId } });
      const reserved = reservation.items as unknown as ReservationItem[];
      for (const { productId, quantity } of inLockOrder(reserved)) {
        // updateMany: the product may have been deleted since
        await tx.product.updateMany({ where: { id: productId }, data: { stock: { increment: quantity } } });
      }
      return reserved;
    });
    if (items.length > 0) await invalidate(items);
  }
}
