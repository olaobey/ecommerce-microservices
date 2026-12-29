import pino from 'pino';
import { env } from '../config/env';
import { currentRequestId } from './context';

/**
 * Only whitelisted error fields are logged. Axios errors carry the full request
 * (credentials, one-time codes), so they must never be serialised whole.
 */
export const serializeError = (err: any) => ({
  type: err?.name,
  message: err?.message,
  code: err?.code,
  statusCode: err?.statusCode ?? err?.response?.status,
  stack: err?.stack,
});

export const logger = pino({
  name: 'payment-service',
  level: env.LOG_LEVEL,
  serializers: { err: serializeError },
  mixin: () => {
    const requestId = currentRequestId();
    return requestId ? { requestId } : {};
  },
});
