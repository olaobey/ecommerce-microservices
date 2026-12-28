import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import client from 'prom-client';
import { requestContext } from '../utils/context';
import { logger } from '../utils/logger';

export const registry = new client.Registry();
client.collectDefaultMetrics({ register: registry });

const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status'],
  registers: [registry],
});

const REQUEST_ID = /^[\w-]{8,64}$/;

/** Assigns a request ID, writes one access log line and records latency. */
export const observability = (req: Request, res: Response, next: NextFunction) => {
  const incoming = req.header('x-request-id');
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('x-request-id', requestId);

  // The query string is deliberately not logged: it can contain OAuth codes.
  const path = req.originalUrl.split('?')[0];
  const start = process.hrtime.bigint();

  requestContext.run({ requestId }, () => {
    res.on('finish', () => {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      const route = req.route ? `${req.baseUrl}${req.route.path}` : 'unmatched';
      httpDuration.observe({ method: req.method, route, status: res.statusCode }, seconds);
      if (path !== '/health' && path !== '/ready' && path !== '/metrics') {
        logger.info(
          { requestId, method: req.method, path, status: res.statusCode, ms: Math.round(seconds * 1000) },
          'request',
        );
      }
    });
    next();
  });
};

export const metricsHandler = async (_req: Request, res: Response) => {
  res.setHeader('Content-Type', registry.contentType);
  res.send(await registry.metrics());
};
