import * as dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

// docker compose passes unset variables as empty strings
const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(3004),
  LOG_LEVEL: z.string().default('info'),
  DATABASE_URL: z.string().min(1),
  KAFKA_BROKERS: z.string().default('localhost:9092'),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  INTERNAL_SERVICE_TOKEN: z.string().min(32, 'must be at least 32 characters'),
  ORDER_SERVICE_URL: z.string().url().default('http://localhost:3003'),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  LOGO_URL: optional,
  PAYSTACK_SECRET_KEY: optional,
  FLUTTERWAVE_SECRET_KEY: optional,
  FLUTTERWAVE_WEBHOOK_HASH: optional,
  BANK_NAME: optional,
  BANK_ACCOUNT_NUMBER: optional,
  BANK_ACCOUNT_NAME: optional,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;
