import express, { Express } from 'express';
import helmet from 'helmet';
import { handleWebhook, interswitchReturn } from './controllers/webhook.controller';
import { errorHandler, notFound } from './middleware/error.middleware';
import { metricsHandler, observability } from './middleware/observability.middleware';
import paymentRoutes from './routes/payment.routes';
import { asyncHandler } from './utils/async-handler';
import prisma from './utils/prisma';

const app: Express = express();

app.disable('x-powered-by');
app.use(observability);
app.use(helmet());

// Before the JSON parser: signatures are computed over the exact bytes received
app.post(
  '/api/payments/webhooks/:gateway',
  express.raw({ type: () => true, limit: '1mb' }),
  asyncHandler(handleWebhook),
);

app.post('/api/payments/interswitch/return', express.urlencoded({ extended: false, limit: '20kb' }), interswitchReturn);

app.use(express.json({ limit: '100kb' }));

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'OK', service: 'payment-service' });
});
app.get(
  '/ready',
  asyncHandler(async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: 'READY' });
  }),
);
app.get('/metrics', metricsHandler);

app.use('/api/payments', paymentRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
