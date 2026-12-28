import { testDatabaseUrl } from './database';

Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: testDatabaseUrl,
  JWT_SECRET: 'test-jwt-secret-that-is-long-enough-123',
  INTERNAL_SERVICE_TOKEN: 'test-internal-token-long-enough-12345',
});
