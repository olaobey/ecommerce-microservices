jest.mock('ioredis', () => jest.requireActual('./fake-redis'));

import request from 'supertest';
import app from '../src/app';
import { cookieStateStore } from '../src/config/passport';
import { AuthService } from '../src/services/auth.service';
import { EmailClient } from '../src/services/email.client';
import { resolveOAuthUser } from '../src/services/oauth.service';
import { serializeError } from '../src/utils/logger';
import prisma from '../src/utils/prisma';

const sent: Record<string, string> = {};
const capture = async (to: string, code: string) => {
  sent[to] = code;
};
const verification = jest.spyOn(EmailClient.prototype, 'sendVerificationEmail').mockImplementation(capture);
jest.spyOn(EmailClient.prototype, 'sendPasswordResetEmail').mockImplementation(capture);
jest.spyOn(EmailClient.prototype, 'sendWelcomeEmail').mockResolvedValue();

const post = (path: string, body: object) => request(app).post(`/api/auth${path}`).send(body);
const password = 'correct-horse';
const wrong = (code: string) => (code === '111111' ? '222222' : '111111');

const createVerified = async (email: string) => {
  await post('/register', { email, password }).expect(201);
  await post('/verify-email', { email, code: sent[email] }).expect(200);
};
const waitForCode = async (email: string) => {
  for (let i = 0; i < 100 && !sent[email]; i++) await new Promise((r) => setTimeout(r, 20));
  return sent[email];
};

afterAll(() => prisma.$disconnect());

describe('registration', () => {
  it('ignores a role supplied by the client', async () => {
    const res = await post('/register', { email: 'evil@x.com', password, role: 'ADMIN' }).expect(201);
    expect(res.body.data.user.role).toBe('USER');
    expect((await prisma.user.findUniqueOrThrow({ where: { email: 'evil@x.com' } })).role).toBe('USER');
  });

  it('succeeds when the email cannot be sent', async () => {
    verification.mockRejectedValueOnce(new Error('smtp down'));
    await post('/register', { email: 'nomail@x.com', password }).expect(201);
  });

  it('rejects duplicates and weak passwords', async () => {
    await post('/register', { email: 'evil@x.com', password }).expect(409);
    await post('/register', { email: 'weak@x.com', password: '1234567' }).expect(400);
  });

  it('issues a new code only after the cooldown', async () => {
    const email = 'resend@x.com';
    await post('/register', { email, password });
    const first = sent[email];
    await post('/resend-verification', { email }).expect(200);
    expect(sent[email]).toBe(first);
    await prisma.user.update({ where: { email }, data: { verificationTokenExpiry: new Date(Date.now() + 60_000) } });
    delete sent[email];
    await post('/resend-verification', { email }).expect(200);
    await post('/verify-email', { email, code: await waitForCode(email) }).expect(200);
  });
});

describe('login', () => {
  it('requires the right password and a verified address', async () => {
    const email = 'login@x.com';
    await post('/register', { email, password });
    await post('/login', { email, password }).expect(403);
    await post('/verify-email', { email, code: sent[email] }).expect(200);
    await post('/login', { email, password: 'nope' }).expect(401);
    await post('/login', { email: 'nobody@x.com', password }).expect(401);
    const { body } = await post('/login', { email, password }).expect(200);
    const auth = { Authorization: `Bearer ${body.data.token}` };
    await request(app).get('/api/auth/me').set(auth).expect(200);
    await request(app).get('/api/auth/users').set(auth).expect(403);
  });

  it('rejects requests without a valid token', async () => {
    await request(app).get('/api/auth/me').expect(401);
    await request(app).get('/api/auth/me').set('Authorization', 'Bearer ').expect(401);
    await request(app).get('/api/auth/me').set('Authorization', 'Bearer x.y.z').expect(401);
  });
});

describe('password reset', () => {
  it('locks the code after 5 wrong attempts, even when they run in parallel', async () => {
    const email = 'brute@x.com';
    await createVerified(email);
    delete sent[email];
    await post('/forgot-password', { email }).expect(200);
    const code = await waitForCode(email);
    await Promise.all(
      Array.from({ length: 20 }, () =>
        post('/reset-password', { email, code: wrong(code), newPassword: 'hacked-123' }),
      ),
    );
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).resetPasswordAttempts).toBe(5);
    await post('/reset-password', { email, code, newPassword: 'hacked-123' }).expect(400);
    await post('/login', { email, password }).expect(200);
  });

  it('works once with the right code', async () => {
    const email = 'reset@x.com';
    await createVerified(email);
    delete sent[email];
    await post('/forgot-password', { email });
    const body = { email, code: await waitForCode(email), newPassword: 'brand-new-pass' };
    await post('/reset-password', body).expect(200);
    await post('/reset-password', body).expect(400);
    await post('/login', { email, password: 'brand-new-pass' }).expect(200);
  });

  it('answers the same for known and unknown addresses', async () => {
    const known = await post('/forgot-password', { email: 'reset@x.com' });
    const unknown = await post('/forgot-password', { email: 'ghost@x.com' });
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
  });
});

describe('sessions', () => {
  const login = async (email: string) => (await post('/login', { email, password }).expect(200)).body.data;
  const me = (token: string) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
  const age = (email: string) =>
    prisma.refreshToken.updateMany({
      where: { user: { email }, usedAt: { not: null } },
      data: { usedAt: new Date(Date.now() - 60_000) },
    });

  it('renew with a single-use token and end when an old token is replayed', async () => {
    const email = 'session@x.com';
    await createVerified(email);
    const { refreshToken, expiresIn } = await login(email);
    expect(expiresIn).toBe(900);
    const results = await Promise.all([1, 2, 3].map(() => post('/refresh', { refreshToken })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    const next = results.find((r) => r.status === 200)!.body.data;
    await me(next.token).expect(200);

    await age(email);
    await post('/refresh', { refreshToken }).expect(401);
    await post('/refresh', { refreshToken: next.refreshToken }).expect(401);
  });

  it('end on logout without touching other devices', async () => {
    const [phone, laptop] = [await login('session@x.com'), await login('session@x.com')];
    await post('/logout', { refreshToken: phone.refreshToken }).expect(204);
    await post('/refresh', { refreshToken: phone.refreshToken }).expect(401);
    await post('/refresh', { refreshToken: laptop.refreshToken }).expect(200);
  });

  it('all end at once after a password reset or "log out everywhere"', async () => {
    const email = 'session@x.com';
    const before = await login(email);
    delete sent[email];
    await post('/forgot-password', { email });
    await post('/reset-password', { email, code: await waitForCode(email), newPassword: password }).expect(200);
    await me(before.token).expect(401);
    await post('/refresh', { refreshToken: before.refreshToken }).expect(401);

    const after = await login(email);
    await me(after.token).expect(200);
    await request(app).post('/api/auth/logout-all').set('Authorization', `Bearer ${after.token}`).expect(204);
    await me(after.token).expect(401);
  });
});

describe('OAuth', () => {
  const profile = { provider: 'google' as const, providerId: 'g1', emailVerified: true };

  it('exchanges a code for a token only once', async () => {
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email: 'reset@x.com' } });
    const code = await new AuthService().createOAuthCode(id);
    const { body } = await post('/oauth/exchange', { code }).expect(200);
    expect(body.data.token).toBeTruthy();
    await post('/oauth/exchange', { code }).expect(400);
  });

  it('does not link an account on an unproven address', async () => {
    await expect(
      resolveOAuthUser({ ...profile, provider: 'facebook', email: 'reset@x.com', emailVerified: false }),
    ).rejects.toMatchObject({ code: 'OAUTH_ACCOUNT_EXISTS' });
  });

  it('drops a password that was set before the address was proven', async () => {
    await post('/register', { email: 'squat@x.com', password });
    const user = await resolveOAuthUser({ ...profile, email: 'squat@x.com' });
    expect(user).toMatchObject({ password: null, isVerified: true, googleId: 'g1' });
  });

  it('accepts only the state of the browser that started the flow', () => {
    const res = { cookie: jest.fn(), clearCookie: jest.fn() };
    let state = '';
    cookieStateStore.store({ res } as any, (_err, value) => (state = value!));
    const verify = (cookie: string | undefined, value: string) => {
      const done = jest.fn();
      cookieStateStore.verify({ res, headers: { cookie } } as any, value, done);
      return done.mock.calls[0][1];
    };
    expect(verify(`a=b; oauth_state=${state}`, state)).toBe(true);
    expect(verify(undefined, state)).toBe(false);
    expect(verify('oauth_state=other', state)).toBe(false);
    expect(verify(undefined, undefined as any)).toBe(false);
  });
});

it('never logs the body of a failed request', () => {
  const err = Object.assign(new Error('failed'), { config: { data: 'code is 123456' } });
  expect(JSON.stringify(serializeError(err))).not.toContain('123456');
});
