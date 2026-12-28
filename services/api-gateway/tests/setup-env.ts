Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: 'https://shop.example',
  AUTH_SERVICE_URL: 'http://127.0.0.1:45001',
  ORDER_SERVICE_URL: 'http://127.0.0.1:45001',
  PRODUCT_SERVICE_URL: 'http://127.0.0.1:45999',
  PAYMENT_SERVICE_URL: 'http://127.0.0.1:45001',
  AUTH_RATE_LIMIT_PER_15_MINUTES: '3',
});
