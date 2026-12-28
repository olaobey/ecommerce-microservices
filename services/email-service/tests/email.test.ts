const send = jest.fn();
jest.mock('ioredis', () => jest.requireActual('./fake-redis'));
jest.mock('kafkajs', () => ({
  Kafka: class {
    producer = () => ({ connect: async () => undefined, send, disconnect: async () => undefined });
  },
}));

import request from 'supertest';
import app from '../src/app';
import { transporter } from '../src/config/email';
import { handlePaymentEvent } from '../src/consumers/payment.consumer';
import { processMessage } from '../src/utils/kafka';

const sendMail = jest.spyOn(transporter, 'sendMail');
const mail = { to: 'a@x.com', subject: 's', text: 't' };
const event = { eventId: 'e1', reference: 'r', type: 'CREDIT', amount: '5.00', currency: 'NGN', email: 'a@x.com' };
const raw = (value: string) => ({ key: null, value: Buffer.from(value) });
const noDelay = [0, 0];

beforeEach(() => {
  send.mockReset();
  sendMail.mockReset().mockResolvedValue({ messageId: '1' } as never);
});

it('sends mail only for other services', async () => {
  await request(app).post('/internal/notifications/send').send(mail).expect(401);
  await request(app).post('/api/notifications/send').send(mail).expect(404);
  expect(sendMail).not.toHaveBeenCalled();
  await request(app)
    .post('/internal/notifications/send')
    .set('x-internal-token', process.env.INTERNAL_SERVICE_TOKEN!)
    .send(mail)
    .expect(200);
});

it('sends one receipt per event', async () => {
  await handlePaymentEvent(event, 'payment.success');
  await handlePaymentEvent(event, 'payment.success');
  expect(sendMail).toHaveBeenCalledTimes(1);
});

describe('message processing', () => {
  it('retries temporary failures', async () => {
    const handler = jest.fn().mockRejectedValueOnce(new Error('smtp')).mockResolvedValue(undefined);
    await processMessage('t', raw('{}'), handler, undefined, noDelay);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalled();
  });

  it('parks a message after the last retry, and immediately if it is malformed', async () => {
    const handler = jest.fn().mockRejectedValue(new Error('smtp'));
    await processMessage('t', raw('{}'), handler, undefined, noDelay);
    expect(handler).toHaveBeenCalledTimes(3);
    await processMessage('t', raw('not json'), handler, undefined, noDelay);
    expect(handler).toHaveBeenCalledTimes(3);
    expect(send.mock.calls.map(([m]) => m.topic)).toEqual(['t.email-service.dlq', 't.email-service.dlq']);
  });

  it('reports failure when the message cannot be parked, so that Kafka redelivers it', async () => {
    send.mockRejectedValue(new Error('kafka down'));
    await expect(processMessage('t', raw('not json'), jest.fn(), undefined, noDelay)).rejects.toThrow('kafka down');
  });
});
