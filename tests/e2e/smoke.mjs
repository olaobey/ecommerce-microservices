// Buys something through the gateway of a running system.
// ADMIN_EMAIL / ADMIN_PASSWORD must exist (npm run create-admin). Mail is read from Mailpit.
import assert from 'node:assert/strict';

const API = process.env.API_URL ?? 'http://localhost:3000/api';
const MAIL = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const run = Date.now();
const email = `ada-${run}@example.com`;
const password = 'a-long-password';

const call = async (method, path, { token, body, expect = 200 } = {}) => {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  assert.equal(res.status, expect, `${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text).data : undefined;
};

const until = async (what, check) => {
  for (let i = 0; i < 60; i++) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Timed out waiting for: ${what}`);
};

const mail = (subject) =>
  until(`mail "${subject}"`, async () => {
    const { messages } = await (await fetch(`${MAIL}/api/v1/messages?limit=200`)).json();
    const found = messages.find((m) => m.Subject === subject && m.To.some((to) => to.Address === email));
    return found && (await (await fetch(`${MAIL}/api/v1/message/${found.ID}`)).json()).Text;
  });

const step = (name) => console.log(`- ${name}`);

step('register, verify by email, renew the session');
await call('POST', '/auth/register', { body: { email, password }, expect: 201 });
const [code] = /\d{6}/.exec(await mail('Verify Your Email Address'));
const session = await call('POST', '/auth/verify-email', { body: { email, code } });
const { token } = await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } });
const { user } = await call('GET', '/auth/me', { token });

step('an administrator adds a product');
const admin = (
  await call('POST', '/auth/login', { body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })
).token;
const { category } = await call('POST', '/categories', { token: admin, body: { name: `c-${run}` }, expect: 201 });
const { product } = await call('POST', '/products', {
  token: admin,
  body: { name: 'Phone', price: 19.99, stock: 3, categoryId: category.id },
  expect: 201,
});
const stock = async () => (await call('GET', `/products/${product.id}`)).product.stock;
await call('DELETE', `/products/${product.id}`, { token, expect: 403 });

step('order and pay from the wallet');
const items = [{ productId: product.id, quantity: 2 }];
const { order } = await call('POST', '/orders', { token, body: { items }, expect: 201 });
await call('POST', '/orders', { token, body: { items }, expect: 400 });
assert.equal(await stock(), 1);
await call('POST', '/payments/wallet/credit', {
  token: admin,
  body: { userId: user.id, amount: 100, reference: `seed-${run}` },
});
const pay = { email, paymentMethod: 'WALLET', purpose: 'ORDER_PAYMENT', orderId: order.id };
const { reference } = await call('POST', '/payments/initialize', { token, body: pay });
await until('order PAID through Kafka', async () => (await call('GET', `/orders/${order.id}`, { token })).status === 'PAID');
await mail('Wallet Debit Successful');
assert.equal((await call('GET', '/payments/wallet', { token })).balance, 60.02);

step('cancel and refund');
await call('POST', '/payments/refunds', { token: admin, body: { reference }, expect: 409 });
await call('PUT', `/orders/${order.id}/status`, { token: admin, body: { status: 'CANCELLED' } });
assert.equal(await stock(), 3);
const isOpen = async () =>
  (await call('GET', '/orders/payment-issues?limit=100', { token: admin })).issues.some((i) => i.reference === reference);
assert.equal(await isOpen(), true);
await call('POST', '/payments/refunds', { token: admin, body: { reference } });
assert.equal((await call('GET', '/payments/wallet', { token })).balance, 100);
await until('payment issue closed through Kafka', async () => !(await isOpen()));
await mail('Refund Processed');

step('log out everywhere');
await call('POST', '/auth/logout-all', { token, expect: 204 });
await call('GET', '/orders', { token, expect: 401 });

console.log('Everything works.');
