import * as dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(3003),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  KAFKA_BROKERS: z.string().default('localhost:9092'),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  INTERNAL_SERVICE_TOKEN: z.string().min(32, 'must be at least 32 characters'),
  PRODUCT_SERVICE_URL: z.string().url().default('http://localhost:3002'),
  /** Unpaid orders are cancelled and their stock is returned after this long */
  ORDER_PAYMENT_TTL_MINUTES: z.coerce.number().int().positive().default(60),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;
