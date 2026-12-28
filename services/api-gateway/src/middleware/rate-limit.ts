import { Options, rateLimit } from 'express-rate-limit';
import Redis from 'ioredis';
import { RedisStore } from 'rate-limit-redis';
import { env } from '../config/env';
import { logger } from '../utils/logger';

/** Counters live in Redis so that all gateway replicas share them. */
export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  commandTimeout: 1000,
  retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
});
redis.on('error', (err) => logger.warn({ err }, 'redis error'));

const limiter = (prefix: string, windowMs: number, limit: number, options: Partial<Options> = {}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // A Redis outage must not take the shop down
    passOnStoreError: true,
    store: new RedisStore({
      prefix: `rate:${prefix}:`,
      sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<any>,
    }),
    message: { status: 'error', message: 'Too many requests, please try again later' },
    ...options,
  });

export const apiLimiter = limiter('api', 60_000, env.RATE_LIMIT_PER_MINUTE, {
  // Payment providers send webhooks in bursts and are authenticated by signature
  skip: (req) => req.path.startsWith('/payments/webhooks/'),
});

/** Slows down guessing of passwords and codes. */
export const authLimiter = limiter('auth', 15 * 60_000, env.AUTH_RATE_LIMIT_PER_15_MINUTES);
