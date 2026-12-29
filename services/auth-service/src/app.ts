import express, { Express } from 'express';
import helmet from 'helmet';
import { errorHandler, notFound } from './middleware/error.middleware';
import { metricsHandler, observability } from './middleware/observability.middleware';
import authRoutes from './routes/auth.routes';
import { asyncHandler } from './utils/async-handler';
import prisma from './utils/prisma';

const app: Express = express();

app.disable('x-powered-by');
app.use(observability);
app.use(helmet());
app.use(express.json({ limit: '100kb' }));

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'OK', service: 'auth-service' });
});
app.get(
  '/ready',
  asyncHandler(async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: 'READY' });
  }),
);
app.get('/metrics', metricsHandler);

app.use('/api/auth', authRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
