import express, { Express } from 'express';
import helmet from 'helmet';
import { errorHandler, notFound } from './middleware/error.middleware';
import { metricsHandler, observability } from './middleware/observability.middleware';
import emailRoutes from './routes/email.routes';

const app: Express = express();

app.disable('x-powered-by');
app.use(observability);
app.use(helmet());
app.use(express.json({ limit: '100kb' }));

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'OK', service: 'email-service' });
});
app.get('/metrics', metricsHandler);

app.use('/internal/notifications', emailRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
