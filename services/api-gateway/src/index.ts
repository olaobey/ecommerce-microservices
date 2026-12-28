import { createServer } from 'http';
import app from './app';
import { env } from './config/env';
import { registry } from './middleware/observability.middleware';
import { redis } from './middleware/rate-limit';
import { logger } from './utils/logger';
import { registerShutdown } from './utils/shutdown';

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'api-gateway started'));

const metrics = createServer(async (_req, res) => {
  res.setHeader('Content-Type', registry.contentType);
  res.end(await registry.metrics());
}).listen(env.METRICS_PORT);

registerShutdown(server, [() => metrics.close(), () => redis.disconnect()]);
