import * as dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(3000),
  /** Prometheus metrics are served on their own port, which must not be public */
  METRICS_PORT: z.coerce.number().default(9100),
  LOG_LEVEL: z.string().default('info'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  AUTH_SERVICE_URL: z.string().url().default('http://localhost:3001'),
  PRODUCT_SERVICE_URL: z.string().url().default('http://localhost:3002'),
  ORDER_SERVICE_URL: z.string().url().default('http://localhost:3003'),
  PAYMENT_SERVICE_URL: z.string().url().default('http://localhost:3004'),
  /** Comma-separated list of websites that may call the API from a browser */
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  /** Number of reverse proxies in front of the gateway. Client IPs are wrong if this is wrong. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_PER_15_MINUTES: z.coerce.number().int().positive().default(20),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;
