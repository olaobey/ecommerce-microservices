Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  INTERNAL_SERVICE_TOKEN: 'test-internal-token-long-enough-12345',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '2525',
});
