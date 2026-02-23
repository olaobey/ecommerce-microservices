import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { createProxyMiddleware } from 'http-proxy-middleware';
import * as dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(helmet());
app.use(morgan('dev'));

// Routing
const authServiceUrl = process.env.AUTH_SERVICE_URL || 'http://localhost:3001';
const productServiceUrl = process.env.PRODUCT_SERVICE_URL || 'http://localhost:3002';

app.use(
  '/api/auth',
  createProxyMiddleware({
    target: authServiceUrl,
    changeOrigin: true,
    pathRewrite: {
      '^/api/auth': '/api/auth', // Keep prefix if service expects it, or remove if not. My service expects /api/auth prefix? No, my service router is mounted at /api/auth.
      // Wait, in auth-service: app.use('/api/auth', authRoutes).
      // So if I request gateway/api/auth/login -> auth-service/api/auth/login.
      // This is correct.
    },
  })
);

app.use(
  '/api/products',
  createProxyMiddleware({
    target: productServiceUrl,
    changeOrigin: true,
  })
);

app.use(
  '/api/categories',
  createProxyMiddleware({
    target: productServiceUrl,
    changeOrigin: true,
  })
);

const orderServiceUrl = process.env.ORDER_SERVICE_URL || 'http://localhost:3003';

app.use(
  '/api/orders',
  createProxyMiddleware({
    target: orderServiceUrl,
    changeOrigin: true,
  })
);

const paymentServiceUrl = process.env.PAYMENT_SERVICE_URL || 'http://localhost:3004';

app.use(
  '/api/payments',
  createProxyMiddleware({
    target: paymentServiceUrl,
    changeOrigin: true,
  })
);

const emailServiceUrl = process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:3005';

app.use(
  '/api/notifications',
  createProxyMiddleware({
    target: emailServiceUrl,
    changeOrigin: true,
  })
);

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', service: 'api-gateway' });
});

app.listen(PORT, () => {
  console.log(`API Gateway running on port ${PORT}`);
});
