jest.mock('ioredis', () => jest.requireActual('./fake-redis'));

import { randomUUID } from 'crypto';
import request from 'supertest';
import app from '../src/app';
import prisma from '../src/utils/prisma';
import { bearer, internal } from './tokens';

const admin = bearer('admin', 'ADMIN');
const user = bearer('user');
let categoryId: string;

const createProduct = async (stock: number, price = 19.99) => {
  const res = await request(app)
    .post('/api/products')
    .set(admin)
    .send({ name: 'Phone', price, stock, categoryId })
    .expect(201);
  return res.body.data.product;
};
const reserve = (orderId: string, items: object[]) =>
  request(app).post('/internal/reservations').set(internal).send({ orderId, items });
const release = (orderId: string) => request(app).post(`/internal/reservations/${orderId}/release`).set(internal);
const stockOf = async (id: string) => (await prisma.product.findUniqueOrThrow({ where: { id } })).stock;

beforeAll(async () => {
  const res = await request(app).post('/api/categories').set(admin).send({ name: 'Phones' }).expect(201);
  categoryId = res.body.data.category.id;
});
afterAll(() => prisma.$disconnect());

describe('access control', () => {
  it('lets only administrators change the catalogue', async () => {
    const { id } = await createProduct(1);
    await request(app).delete(`/api/products/${id}`).expect(401);
    await request(app).delete(`/api/products/${id}`).set(user).expect(403);
    await request(app).put(`/api/products/${id}`).set(user).send({ price: 1 }).expect(403);
    await request(app).post('/api/products').set(user).send({}).expect(403);
    await request(app).post('/api/categories').set(user).send({ name: 'x' }).expect(403);
    await request(app).delete(`/api/products/${id}`).set(admin).expect(204);
    await request(app).get(`/api/products/${id}`).expect(404);
  });

  it('rejects tokens signed with the old public default key', async () => {
    await request(app)
      .delete('/api/products/x')
      .set(bearer('a', 'ADMIN', 'your-secret-key'))
      .expect(401);
  });

  it('protects internal routes', async () => {
    await request(app).post('/internal/reservations').send({}).expect(401);
    await request(app).post('/internal/reservations').set('x-internal-token', 'guess').send({}).expect(401);
  });
});

describe('prices', () => {
  it('are stored exactly and returned as numbers', async () => {
    const product = await createProduct(1, 19.99);
    expect(product.price).toBe(19.99);
    const quote = await request(app)
      .post('/internal/products/quote')
      .set(internal)
      .send({ productIds: [product.id] });
    expect(quote.body.data.products[0].price).toBe('19.99');
    await request(app).put(`/api/products/${product.id}`).set(admin).send({ price: 1.234 }).expect(400);
  });
});

describe('stock', () => {
  it('is never oversold by parallel orders', async () => {
    const { id } = await createProduct(5);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => reserve(randomUUID(), [{ productId: id, quantity: 1 }])),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(5);
    expect(results.filter((r) => r.status === 409)).toHaveLength(15);
    expect(await stockOf(id)).toBe(0);
  });

  it('takes all items or none', async () => {
    const a = await createProduct(5);
    const b = await createProduct(1);
    await reserve(randomUUID(), [
      { productId: a.id, quantity: 2 },
      { productId: b.id, quantity: 2 },
    ]).expect(409);
    expect([await stockOf(a.id), await stockOf(b.id)]).toEqual([5, 1]);
  });

  it('is reserved and released once per order, however often it is requested', async () => {
    const { id } = await createProduct(5);
    const orderId = randomUUID();
    const items = [{ productId: id, quantity: 2 }];
    await Promise.all([reserve(orderId, items), reserve(orderId, items), reserve(orderId, items)]);
    expect(await stockOf(id)).toBe(3);
    await Promise.all([release(orderId), release(orderId), release(orderId)]);
    expect(await stockOf(id)).toBe(5);
  });

  it('cannot be reserved after the order was released', async () => {
    const { id } = await createProduct(5);
    const orderId = randomUUID();
    await release(orderId).expect(200);
    await reserve(orderId, [{ productId: id, quantity: 1 }]).expect(409);
    expect(await stockOf(id)).toBe(5);
  });
});

describe('uploads', () => {
  it('rejects files that are not images', async () => {
    const res = await request(app)
      .post('/api/products')
      .set(admin)
      .attach('images', Buffer.from('x'), { filename: 'a.html', contentType: 'text/html' });
    expect(res.status).toBe(400);
  });

  it('says so when image storage is not configured', async () => {
    const res = await request(app)
      .post('/api/products')
      .set(admin)
      .field({ name: 'n', price: '5', stock: '1', categoryId })
      .attach('images', Buffer.from('x'), { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(503);
  });
});

describe('listing', () => {
  it('has pages, search and a category filter, and hides inactive products', async () => {
    const category = await request(app).post('/api/categories').set(admin).send({ name: 'Books' });
    const books = category.body.data.category.id;
    for (const [name, isActive] of [
      ['Blue book', true],
      ['Red book', true],
      ['Hidden book', false],
    ] as const) {
      await request(app)
        .post('/api/products')
        .set(admin)
        .send({ name, isActive, price: 5, stock: 1, categoryId: books })
        .expect(201);
    }
    const list = async (query: string, headers = {}) =>
      (await request(app).get(`/api/products?categoryId=${books}${query}`).set(headers).expect(200)).body.data;

    expect((await list('&limit=1')).pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect((await list('&search=BLUE')).products.map((p: any) => p.name)).toEqual(['Blue book']);

    await request(app).get('/api/products?includeInactive=true').expect(401);
    await request(app).get('/api/products?includeInactive=true').set(user).expect(403);
    const all = await list('&includeInactive=true', admin);
    expect(all.products).toHaveLength(3);
    const hidden = all.products.find((p: any) => !p.isActive);
    await request(app).get(`/api/products/${hidden.id}`).expect(404);
    await request(app).get('/api/products?limit=1000').expect(400);
  });
});
