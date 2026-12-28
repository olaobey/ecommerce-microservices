import Redis from 'ioredis';
import { env } from '../config/env';
import { logger } from './logger';

// Fail fast: a Redis outage must degrade caching, not hang every request.
const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  commandTimeout: 1000,
  retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
});

redis.on('error', (err) => logger.warn({ err }, 'redis error'));

export default redis;

/** Best-effort cache: failures are logged and treated as a miss. */
export const cache = {
  async get<T>(key: string): Promise<T | null> {
    try {
      const data = await redis.get(key);
      return data ? (JSON.parse(data) as T) : null;
    } catch (err) {
      logger.warn({ err, key }, 'cache read failed');
      return null;
    }
  },

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (err) {
      logger.warn({ err, key }, 'cache write failed');
    }
  },

  async del(...keys: string[]): Promise<void> {
    try {
      await redis.del(...keys);
    } catch (err) {
      logger.warn({ err, keys }, 'cache invalidation failed');
    }
  },
};
