jest.mock('ioredis', () => jest.requireActual('./fake-redis'));
jest.mock('../src/services/product.client');

import request from 'supertest';
import app from '../src/app';
import { handlePaymentEvent } from '../src/consumers/payment.consumer';
import { OrderService } from '../src/services/order.service';
import * as products from '../src/services/product.client';
import { AppError } from '../src/utils/errors';
import prisma from '../src/utils/prisma';
import { bearer, internal } from './tokens';

const quote = jest.mocked(products.quoteProducts);
const reserve = jest.mocked(products.reserveStock);
const release = jest.mocked(products.releaseStock);
const service = new OrderService();
const alice = bearer('alice');
const admin = bearer('admin', 'ADMIN');

const createOrder = async () => {
  const res = await request(app)
    .post('/api/orders')
    .set(alice)
    .send({
      items: [
        { productId: 'p1', quantity: 2 },
        { productId: 'p1', quantity: 1 },
      ],
    })
    .expect(201);
  return res.body.data.order;
};
const event = (orderId: string, extra = {}) => ({
  eventId: 'e',
  reference: `ref-${orderId}`,
  purpose: 'ORDER_PAYMENT',
  orderId,
  amount: '59.97',
  currency: 'NGN',
  ...extra,
});
const find = (id: string) => prisma.order.findUnique({ where: { id } });
const issues = (orderId: string) => prisma.paymentIssue.findMany({ where: { orderId } });

beforeEach(() => {
  jest.resetAllMocks();
  quote.mockResolvedValue([{ id: 'p1', name: 'Phone', price: '19.99' }]);
});
afterAll(() => prisma.$disconnect());

describe('creating orders', () => {
  it('merges repeated products and totals exactly', async () => {
    const order = await createOrder();
    expect(order.totalAmount).toBe('59.97');
    expect(reserve).toHaveBeenCalledWith(order.id, [{ productId: 'p1', quantity: 3 }]);
  });

  it('keeps nothing when stock is refused', async () => {
    reserve.mockRejectedValue(new AppError(400, 'Insufficient stock for Phone'));
    const before = await prisma.order.count();
    await request(app)
      .post('/api/orders')
      .set(alice)
      .send({ items: [{ productId: 'p1', quantity: 1 }] })
      .expect(400);
    expect(await prisma.order.count()).toBe(before);
  });

  it('cancels and later releases when the reservation outcome is unknown', async () => {
    reserve.mockRejectedValue(new Error('timeout'));
    await request(app)
      .post('/api/orders')
      .set(alice)
      .send({ items: [{ productId: 'p1', quantity: 1 }] })
      .expect(503);
    const [order] = await prisma.order.findMany({ where: { stockReleasedAt: null, status: 'CANCELLED' } });
    release.mockRejectedValueOnce(new Error('still down'));
    await service.runMaintenance();
    expect((await find(order.id))!.stockReleasedAt).toBeNull();
    await service.runMaintenance();
    expect((await find(order.id))!.stockReleasedAt).not.toBeNull();
  });

  it('rejects empty orders and unavailable products', async () => {
    await request(app).post('/api/orders').set(alice).send({ items: [] }).expect(400);
    quote.mockResolvedValue([]);
    await request(app)
      .post('/api/orders')
      .set(alice)
      .send({ items: [{ productId: 'x', quantity: 1 }] })
      .expect(400);
  });
});

describe('access control', () => {
  it('lets only administrators change the status, along allowed steps', async () => {
    const { id } = await createOrder();
    const put = (who: typeof alice, status: string) =>
      request(app).put(`/api/orders/${id}/status`).set(who).send({ status });
    await put(alice, 'PAID').expect(403);
    await put(admin, 'DELIVERED').expect(409);
    await put(admin, 'PAID').expect(200);
    await put(admin, 'SHIPPED').expect(200);
    await put(admin, 'PENDING').expect(409);
  });

  it('hides orders of other users', async () => {
    const { id } = await createOrder();
    await request(app).get(`/api/orders/${id}`).set(bearer('bob')).expect(404);
    await request(app).delete(`/api/orders/${id}`).set(bearer('bob')).expect(404);
    await request(app).get('/api/orders/payment-issues').set(alice).expect(403);
    await request(app).get(`/internal/orders/${id}`).set(alice).expect(401);
    await request(app).get(`/internal/orders/${id}`).set(internal).expect(200);
  });
});

describe('cancelling', () => {
  it('keeps the record, releases stock and refreshes the list', async () => {
    const { id } = await createOrder();
    await request(app).get('/api/orders').set(alice);
    await request(app).delete(`/api/orders/${id}`).set(alice).expect(200);
    expect(release).toHaveBeenCalledWith(id);
    const list = await request(app).get('/api/orders').set(alice);
    expect(list.body.data.orders.find((o: any) => o.id === id).status).toBe('CANCELLED');
    await request(app).delete(`/api/orders/${id}`).set(alice).expect(400);
  });

  it('expires only old unpaid orders', async () => {
    const old = await createOrder();
    const fresh = await createOrder();
    await prisma.order.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 2 * 3600_000) } });
    await service.runMaintenance();
    expect((await find(old.id))!.status).toBe('CANCELLED');
    expect((await find(fresh.id))!.status).toBe('PENDING');
  });
});

describe('payment events', () => {
  it('pay the order once, however often they are delivered', async () => {
    const { id } = await createOrder();
    await Promise.all([1, 2, 3].map(() => handlePaymentEvent(event(id), 'payment.success')));
    expect(await find(id)).toMatchObject({ status: 'PAID', paymentReference: `ref-${id}` });
    expect(await issues(id)).toHaveLength(0);
  });

  it('do not pay an order with too little money or the wrong currency', async () => {
    const { id } = await createOrder();
    await handlePaymentEvent(event(id, { amount: '1.00' }), 'payment.success');
    await handlePaymentEvent(event(id, { currency: 'KES', reference: `kes-${id}` }), 'payment.success');
    expect((await find(id))!.status).toBe('PENDING');
    expect((await issues(id)).map((i) => i.reason)).toEqual(['AMOUNT_MISMATCH', 'AMOUNT_MISMATCH']);
  });

  it('record money that arrives for a cancelled or already paid order', async () => {
    const cancelled = await createOrder();
    await service.cancelOrder(cancelled.id, 'alice');
    await handlePaymentEvent(event(cancelled.id), 'payment.success');
    await handlePaymentEvent(event(cancelled.id), 'payment.success');
    expect((await find(cancelled.id))!.status).toBe('CANCELLED');
    expect((await issues(cancelled.id)).map((i) => i.reason)).toEqual(['ORDER_CANCELLED']);

    const paid = await createOrder();
    await handlePaymentEvent(event(paid.id), 'payment.success');
    await handlePaymentEvent(event(paid.id, { reference: `second-${paid.id}` }), 'payment.success');
    expect((await issues(paid.id)).map((i) => i.reason)).toEqual(['ORDER_PAID']);
  });

  it('ignore wallet top-ups and reject malformed messages', async () => {
    const { id } = await createOrder();
    await handlePaymentEvent(event(id, { purpose: 'TOP_UP' }), 'payment.success');
    expect((await find(id))!.status).toBe('PENDING');
    await expect(handlePaymentEvent({ hello: 1 }, 'payment.success')).rejects.toThrow();
  });

  it('flag a paid order that an administrator cancels', async () => {
    const { id } = await createOrder();
    await handlePaymentEvent(event(id), 'payment.success');
    await service.updateOrderStatus(id, 'CANCELLED');
    expect((await issues(id)).map((i) => i.reason)).toEqual(['PAID_ORDER_CANCELLED']);
  });

  it('close the issue when the payment is refunded, in whichever order the events arrive', async () => {
    for (const refundFirst of [false, true]) {
      const { id } = await createOrder();
      await service.cancelOrder(id, 'alice');
      const paid = () => handlePaymentEvent(event(id), 'payment.success');
      const refunded = () => handlePaymentEvent(event(id), 'payment.refunded');
      await (refundFirst ? refunded().then(paid) : paid().then(refunded));
      expect(await issues(id)).toMatchObject([{ resolvedAt: expect.any(Date) }]);
    }
    const open = await request(app).get('/api/orders/payment-issues').set(admin).expect(200);
    expect(open.body.data.issues.every((i: any) => i.resolvedAt === null)).toBe(true);
  });
});

it('lists orders in pages', async () => {
  const carol = bearer('carol');
  for (let i = 0; i < 3; i++) {
    await request(app)
      .post('/api/orders')
      .set(carol)
      .send({ items: [{ productId: 'p1', quantity: 1 }] })
      .expect(201);
  }
  const page = (n: number) => request(app).get(`/api/orders?limit=2&page=${n}`).set(carol).expect(200);
  const [first, second] = [(await page(1)).body.data, (await page(2)).body.data];
  expect([first.orders.length, second.orders.length]).toEqual([2, 1]);
  expect(first.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
  expect(new Set([...first.orders, ...second.orders].map((o: any) => o.id)).size).toBe(3);
});
