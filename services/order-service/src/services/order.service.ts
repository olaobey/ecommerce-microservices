import prisma from '../utils/prisma';
import axios from 'axios';
import { OrderItemInput } from '../types/order.types';
import { Prisma, OrderStatus } from '@prisma/client';
import { cache } from '../utils/redis';

const PRODUCT_SERVICE_URL =
  process.env.PRODUCT_SERVICE_URL || 'http://localhost:3002/api/products';

export class OrderService {
  async createOrder(userId: string, items: OrderItemInput[]) {
    if (!items || items.length === 0) {
      throw new Error('Order must contain at least one item');
    }

    const productResponses = await Promise.all(
      items.map(item =>
        axios.get(`${PRODUCT_SERVICE_URL}/${item.productId}`, { timeout: 5000 })
      )
    );

    let totalAmount = new Prisma.Decimal(0);
    const orderItemsData = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const product = productResponses[i].data.data.product;

      if (!product) {
        throw new Error(`Product ${item.productId} not found`);
      }

      if (product.stock < item.quantity) {
        throw new Error(`Insufficient stock for ${product.name}`);
      }

      const price = new Prisma.Decimal(product.price);
      totalAmount = totalAmount.add(price.mul(item.quantity));

      orderItemsData.push({
        productId: item.productId,
        quantity: item.quantity,
        price
      });
    }

    const order = await prisma.order.create({
      data: {
        userId,
        totalAmount,
        status: 'PENDING',
        items: {
          create: orderItemsData
        }
      },
      include: { items: true }
    });

    // Invalidate user orders cache
    await cache.del(`orders:user:${userId}`);
    return order;
  }

  async getOrders(userId: string) {
    const cachedOrders = await cache.get(`orders:user:${userId}`);
    if (cachedOrders) return cachedOrders;

    const orders = await prisma.order.findMany({
      where: { userId },
      include: { items: true },
      orderBy: { createdAt: 'desc' }
    });

    await cache.set(`orders:user:${userId}`, orders, 1800); // 30 mins
    return orders;
  }

  async getOrderById(orderId: string, userId: string) {
    const order = await prisma.order.findFirst({
      where: {
        id: orderId,
        userId
      },
      include: { items: true }
    });

    if (!order) {
      throw new Error('Order not found');
    }

    return order;
  }

  async deleteOrder(orderId: string, userId: string) {
    const order = await prisma.order.findFirst({
      where: {
        id: orderId,
        userId
      }
    });

    if (!order) {
      throw new Error('Order not found');
    }

    if (order.status !== 'PENDING') {
      throw new Error('Only pending orders can be cancelled');
    }

    return prisma.order.delete({
      where: { id: orderId }
    });
  }

  async updateOrderStatus(orderId: string, status: OrderStatus) {
    const order = await prisma.order.findUnique({
      where: { id: orderId }
    });

    if (!order) {
      throw new Error('Order not found');
    }

    const updatedOrder = await prisma.order.update({
      where: { id: orderId },
      data: { status },
      include: { items: true }
    });

    // Invalidate caches
    await cache.del(`order:${orderId}`);
    await cache.del(`orders:user:${updatedOrder.userId}`);

    return updatedOrder;
  }
}
