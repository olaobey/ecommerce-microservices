import cors from 'cors';
import express, { Express } from 'express';
import helmet from 'helmet';
import { ServerResponse } from 'http';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { env } from './config/env';
import { observability } from './middleware/observability.middleware';
import { apiLimiter, authLimiter } from './middleware/rate-limit';
import { logger } from './utils/logger';

const app: Express = express();

app.disable('x-powered-by');
app.set('trust proxy', env.TRUST_PROXY_HOPS);
app.use(observability);
app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGINS.split(',').map((origin) => origin.trim()), exposedHeaders: ['x-request-id'] }));

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'OK', service: 'api-gateway' });
});

app.use('/api', apiLimiter);
app.use(
  [
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/verify-email',
    '/api/auth/resend-verification',
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
    '/api/auth/oauth/exchange',
  ],
  authLimiter,
);

/** Only these prefixes are public. Services also have /internal and /metrics, which are not proxied. */
const routes: Record<string, string> = {
  '/api/auth': env.AUTH_SERVICE_URL,
  '/api/products': env.PRODUCT_SERVICE_URL,
  '/api/categories': env.PRODUCT_SERVICE_URL,
  '/api/orders': env.ORDER_SERVICE_URL,
  '/api/payments': env.PAYMENT_SERVICE_URL,
};

for (const [prefix, target] of Object.entries(routes)) {
  app.use(
    prefix,
    createProxyMiddleware({
      target,
      changeOrigin: true,
      xfwd: true,
      timeout: 35_000,
      proxyTimeout: 30_000,
      logLevel: 'silent',
      onProxyReq: (proxyReq, _req, res) => {
        // Clients must not be able to act as an internal service
        proxyReq.removeHeader('x-internal-token');
        proxyReq.setHeader('x-request-id', String(res.getHeader('x-request-id')));
      },
      onError: (err, _req, res) => {
        logger.error({ err, target }, 'upstream request failed');
        if (!(res instanceof ServerResponse)) return;
        if (res.headersSent) {
          res.destroy();
          return;
        }
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: 'Service temporarily unavailable' }));
      },
    }),
  );
}

app.use((_req, res) => {
  res.status(404).json({ status: 'error', message: 'Route not found' });
});

export default app;
