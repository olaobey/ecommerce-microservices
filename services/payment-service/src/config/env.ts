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
  REDIS_URL: z.string().default('redis://localhost:6379'),
  KAFKA_BROKERS: z.string().default('localhost:9092'),
  KAFKA_SSL: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
  KAFKA_SASL_MECHANISM: z.enum(['plain', 'scram-sha-256', 'scram-sha-512']).default('plain'),
  KAFKA_SASL_USERNAME: z.string().optional(),
  KAFKA_SASL_PASSWORD: z.string().optional(),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  INTERNAL_SERVICE_TOKEN: z.string().min(32, 'must be at least 32 characters'),
  ORDER_SERVICE_URL: z.string().url().default('http://localhost:3003'),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  LOGO_URL: optional,
  /** Public address of the API gateway, used for provider callbacks */
  PUBLIC_API_URL: z.string().url().default('http://localhost:3000'),
  PAYSTACK_SECRET_KEY: optional,
  /** Signing secret (whsec_...) for the newer Paystack-Signature header */
  PAYSTACK_WEBHOOK_SECRET: optional,
  FLUTTERWAVE_SECRET_KEY: optional,
  FLUTTERWAVE_WEBHOOK_HASH: optional,
  INTERSWITCH_MERCHANT_CODE: optional,
  INTERSWITCH_PAY_ITEM_ID: optional,
  INTERSWITCH_WEBHOOK_SECRET: optional,
  /** `live` takes real money */
  INTERSWITCH_MODE: z.enum(['test', 'live']).default('test'),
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
