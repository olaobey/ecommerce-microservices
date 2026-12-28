import { testDatabaseUrl } from './database';

Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: testDatabaseUrl,
  JWT_SECRET: 'test-jwt-secret-that-is-long-enough-123',
  INTERNAL_SERVICE_TOKEN: 'test-internal-token-long-enough-12345',
  PAYSTACK_SECRET_KEY: 'sk_test_secret',
  PAYSTACK_WEBHOOK_SECRET: 'whsec_test',
  INTERSWITCH_MERCHANT_CODE: 'MX1',
  INTERSWITCH_PAY_ITEM_ID: 'P1',
  INTERSWITCH_WEBHOOK_SECRET: 'isw_secret',
  FLUTTERWAVE_SECRET_KEY: 'flw_test_secret',
  FLUTTERWAVE_WEBHOOK_HASH: 'flw_hash',
  BANK_NAME: 'Bank',
  BANK_ACCOUNT_NUMBER: '0123456789',
  BANK_ACCOUNT_NAME: 'Shop',
});
