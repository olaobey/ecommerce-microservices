import * as dotenv from 'dotenv';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';

dotenv.config();

/**
 * Loaded with `node --require` so that libraries are instrumented before they are used.
 * Does nothing unless OTEL_EXPORTER_OTLP_ENDPOINT is set.
 */
if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  const sdk = new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME || 'api-gateway',
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => ['/health', '/ready', '/metrics'].includes(req.url ?? ''),
      }),
      new ExpressInstrumentation(),
      new IORedisInstrumentation(),
    ],
  });
  sdk.start();
  process.on('SIGTERM', () => void sdk.shutdown().catch(() => undefined));
}
