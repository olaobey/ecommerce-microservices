jest.mock('../src/services/order.client');
jest.mock('../src/utils/kafka');

import { createHmac, randomUUID } from 'crypto';
import request from 'supertest';
import app from '../src/app';
import { gatewayClient } from '../src/services/gateways/http';
import * as orders from '../src/services/order.client';
import { publishPending } from '../src/services/outbox.publisher';
import * as kafka from '../src/utils/kafka';
import prisma from '../src/utils/prisma';
import { bearer } from './tokens';

const getOrder = jest.mocked(orders.getOrder);
const publish = jest.mocked(kafka.publish);
const gatewayPost = jest.spyOn(gatewayClient, 'post');
const gatewayGet = jest.spyOn(gatewayClient, 'get');
const admin = bearer('admin', 'ADMIN');
let userId: string;

const initialize = (body: object, id = userId) =>
  request(app)
    .post('/api/payments/initialize')
    .set(bearer(id))
    .send({ email: 'a@x.com', ...body });
const topUp = async (paymentMethod = 'PAYSTACK', amount = 500) =>
  (await initialize({ paymentMethod, purpose: 'TOP_UP', amount }).expect(200)).body.data.reference as string;
const webhook = (payload: object, signature?: string) => {
  const raw = JSON.stringify(payload);
  return request(app)
    .post('/api/payments/webhooks/paystack')
    .set('Content-Type', 'application/json')
    .set('x-paystack-signature', signature ?? createHmac('sha512', 'sk_test_secret').update(raw).digest('hex'))
    .send(raw);
};
const charge = (reference: string, amount = 50_000, currency = 'NGN') => ({
  event: 'charge.success',
  data: { id: 1, status: 'success', reference, amount, currency },
});
const balance = async (id = userId) =>
  (await prisma.wallet.findUnique({ where: { userId: id } }))?.balance.toNumber() ?? 0;
const setBalance = (amount: number) => prisma.wallet.create({ data: { userId, balance: amount } });
const status = async (reference: string) =>
  (await prisma.transaction.findUniqueOrThrow({ where: { reference } })).status;
const events = () => prisma.outboxEvent.findMany({ where: { payload: { path: ['userId'], equals: userId } } });

beforeEach(() => {
  jest.resetAllMocks();
  userId = randomUUID();
  gatewayPost.mockResolvedValue({ data: { data: { authorization_url: 'https://pay', link: 'https://pay' } } });
  getOrder.mockImplementation(async (id) => ({
    id,
    userId,
    status: 'PENDING',
    totalAmount: '100.00',
    currency: 'NGN',
  }));
});
afterAll(() => prisma.$disconnect());

describe('access control', () => {
  it('requires a login and takes the user from the token', async () => {
    await request(app).post('/api/payments/initialize').send({}).expect(401);
    await request(app).get('/api/payments/verify/x').expect(401);
    await setBalance(100);
    await initialize(
      { paymentMethod: 'WALLET', purpose: 'ORDER_PAYMENT', orderId: randomUUID(), userId },
      randomUUID(),
    ).expect(404);
    expect(await balance()).toBe(100);
  });

  it("hides other users' payments", async () => {
    const reference = await topUp();
    await request(app).get(`/api/payments/verify/${reference}`).set(bearer('other')).expect(404);
  });

  it('reserves wallet adjustments and transfer decisions for administrators', async () => {
    for (const path of ['wallet/credit', 'wallet/debit', 'bank-transfer/confirm', 'bank-transfer/reject']) {
      await request(app).post(`/api/payments/${path}`).set(bearer(userId)).send({}).expect(403);
    }
  });
});

describe('webhooks', () => {
  it('reject missing and wrong signatures', async () => {
    const reference = await topUp();
    await request(app).post('/api/payments/webhooks/paystack').send(charge(reference)).expect(401);
    await webhook(charge(reference), 'bad').expect(401);
    await request(app)
      .post('/api/payments/webhooks/flutterwave')
      .send({ data: { tx_ref: reference } })
      .expect(401);
    await request(app).post('/api/payments/webhooks/interswitch').send({}).expect(400);
    expect(await status(reference)).toBe('PENDING');
  });

  it('credit the wallet once, even when delivered many times in parallel', async () => {
    const reference = await topUp();
    const results = await Promise.all(Array.from({ length: 10 }, () => webhook(charge(reference))));
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(200));
    expect(await balance()).toBe(500);
    expect(await events()).toHaveLength(1);
  });

  it('do not complete a payment with too little money or another currency', async () => {
    const reference = await topUp();
    await webhook(charge(reference, 100)).expect(200);
    await webhook(charge(reference, 50_000, 'GHS')).expect(200);
    expect(await status(reference)).toBe('PROCESSING');
    expect(await balance()).toBe(0);
  });

  it('confirm Flutterwave payments with its API instead of trusting the body', async () => {
    const reference = await topUp('FLUTTERWAVE');
    gatewayGet.mockResolvedValue({
      data: { data: { id: 9, tx_ref: reference, status: 'pending', amount: 500, currency: 'NGN' } },
    });
    await request(app)
      .post('/api/payments/webhooks/flutterwave')
      .set('verif-hash', 'flw_hash')
      .send({ data: { tx_ref: reference, status: 'successful', amount: 500, currency: 'NGN' } })
      .expect(200);
    expect(await status(reference)).toBe('PENDING');
  });
});

describe('order payments', () => {
  const pay = (extra = {}) =>
    initialize({ paymentMethod: 'WALLET', purpose: 'ORDER_PAYMENT', orderId: randomUUID(), ...extra });

  it('charge the order total, not the amount sent by the client', async () => {
    await setBalance(1000);
    await pay({ amount: 1 }).expect(400);
    await pay().expect(200);
    expect(await balance()).toBe(900);
    expect((await events())[0].payload).toMatchObject({ amount: '100.00', purpose: 'ORDER_PAYMENT', email: 'a@x.com' });
  });

  it('are refused for orders that are not awaiting payment', async () => {
    await setBalance(1000);
    getOrder.mockResolvedValue({ id: 'o', userId, status: 'PAID', totalAmount: '100.00', currency: 'NGN' });
    await pay().expect(409);
  });

  it('cannot pay one order twice in parallel', async () => {
    await setBalance(1000);
    const orderId = randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => pay({ orderId })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(await balance()).toBe(900);
  });

  it('cannot overspend the wallet in parallel', async () => {
    await setBalance(250);
    const results = await Promise.all(Array.from({ length: 6 }, () => pay()));
    expect(results.filter((r) => r.status === 200)).toHaveLength(2);
    expect(await balance()).toBe(50);
  });
});

describe('gateways', () => {
  it('send Paystack a whole number of kobo', async () => {
    await topUp('PAYSTACK', 19.99);
    expect(gatewayPost.mock.calls[0][1]).toMatchObject({ amount: 1999 });
    await initialize({ paymentMethod: 'PAYSTACK', purpose: 'TOP_UP', amount: 1.999 }).expect(400);
  });

  it('keep an unfinished payment pending and complete it later', async () => {
    const reference = await topUp();
    const reply = (state: string) => ({
      data: { data: { id: 1, reference, status: state, amount: 50_000, currency: 'NGN' } },
    });
    const verify = () => request(app).get(`/api/payments/verify/${reference}`).set(bearer(userId));
    gatewayGet.mockResolvedValueOnce(reply('abandoned'));
    await verify().expect(202);
    gatewayGet.mockResolvedValueOnce(reply('success'));
    await verify().expect(200);
    await verify().expect(200);
    expect(await balance()).toBe(500);
  });

  it('no longer offer Interswitch', async () => {
    await initialize({ paymentMethod: 'INTERSWITCH', purpose: 'TOP_UP', amount: 5 }).expect(400);
  });
});

describe('bank transfers', () => {
  it('credit once after an administrator confirms', async () => {
    const reference = await topUp('BANK_TRANSFER');
    const confirm = () => request(app).post('/api/payments/bank-transfer/confirm').set(admin).send({ reference });
    await Promise.all([confirm(), confirm(), confirm()]);
    await confirm().expect(409);
    expect(await balance()).toBe(500);
  });
});

describe('wallet', () => {
  const adjust = (kind: string, amount: number, reference: string = randomUUID()) =>
    request(app).post(`/api/payments/wallet/${kind}`).set(admin).send({ userId, amount, reference });

  it('supports credits and debits with unique references', async () => {
    await adjust('credit', 100, `c-${userId}`).expect(200);
    await adjust('credit', 100, `c-${userId}`).expect(409);
    await adjust('debit', 30.5).expect(200);
    await adjust('debit', 1000).expect(400);
    const wallet = await request(app).get('/api/payments/wallet').set(bearer(userId)).expect(200);
    expect(wallet.body.data).toEqual({ balance: 69.5, currency: 'NGN' });
    const list = await request(app).get('/api/payments/wallet/transactions').set(bearer(userId)).expect(200);
    expect(list.body.data.transactions).toHaveLength(2);
  });
});

describe('outbox', () => {
  it('keeps events until Kafka accepts them', async () => {
    await webhook(charge(await topUp())).expect(200);
    publish.mockRejectedValue(new Error('kafka down'));
    await expect(publishPending()).rejects.toThrow('kafka down');
    expect((await events())[0].publishedAt).toBeNull();

    publish.mockReset();
    await publishPending();
    expect((await events())[0].publishedAt).not.toBeNull();
    expect(await publishPending()).toBe(0);
  });
});
