jest.mock('rate-limit-redis', () => ({
  RedisStore: class extends jest.requireActual('express-rate-limit').MemoryStore {
    validations = { windowMs: () => undefined };
  },
}));
jest.mock(
  'ioredis',
  () =>
    class {
      on() {}
      disconnect() {}
    },
);

import { createServer, IncomingMessage, Server } from 'http';
import request from 'supertest';
import app from '../src/app';

let upstream: Server;
let last: { url?: string; headers: IncomingMessage['headers']; body: string };

beforeAll((done) => {
  upstream = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      last = { url: req.url, headers: req.headers, body };
      res.end('{}');
    });
  }).listen(45001, done);
});
afterAll((done) => {
  upstream.close(done);
  upstream.closeAllConnections();
});

it('forwards the path and body unchanged with a request ID', async () => {
  await request(app)
    .post('/api/payments/webhooks/paystack')
    .send('{"a": 1}')
    .set('Content-Type', 'application/json')
    .expect(200);
  expect(last).toMatchObject({ url: '/api/payments/webhooks/paystack', body: '{"a": 1}' });
  expect(last.headers['x-request-id']).toBeTruthy();
});

it('removes the internal token and does not expose internal routes', async () => {
  await request(app).get('/api/orders').set('x-internal-token', 'stolen').expect(200);
  expect(last.headers['x-internal-token']).toBeUndefined();
  for (const path of ['/internal/orders/1', '/metrics', '/api/notifications/send', '/api/internal']) {
    await request(app).get(path).expect(404);
  }
});

it('allows only configured websites', async () => {
  const ok = await request(app).get('/health').set('Origin', 'https://shop.example');
  expect(ok.headers['access-control-allow-origin']).toBe('https://shop.example');
  const other = await request(app).get('/health').set('Origin', 'https://evil.example');
  expect(other.headers['access-control-allow-origin']).toBeUndefined();
});

it('limits login attempts', async () => {
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await request(app).post('/api/auth/login').send({})).status);
  expect(codes).toEqual([200, 200, 200, 429, 429]);
  await request(app).get('/api/auth/me').expect(200);
});

it('answers 502 when a service is down', async () => {
  const res = await request(app).get('/api/products').expect(502);
  expect(res.body.message).toBe('Service temporarily unavailable');
});
