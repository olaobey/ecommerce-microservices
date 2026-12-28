import axios from 'axios';
import { createHmac, timingSafeEqual } from 'crypto';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { RefundRejected } from './types';

export const gatewayClient = axios.create({ timeout: 15_000 });

/** Hides provider errors from clients and logs them without credentials. */
export const gatewayError = (provider: string, err: any): AppError => {
  logger.error({ err, provider, response: err?.response?.data?.message }, 'payment provider call failed');
  return new AppError(502, `${provider} is unavailable, please try again`, 'GATEWAY_ERROR');
};

export const requireSecret = (provider: string, secret: string | undefined): string => {
  if (!secret) throw new AppError(503, `${provider} payments are not configured`, 'GATEWAY_NOT_CONFIGURED');
  return secret;
};

export const safeEqual = (actual: string, expected: string): boolean => {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** Client errors other than timeouts, conflicts and rate limits mean that nothing was refunded. */
export const refundError = (provider: string, err: any): Error => {
  const status = err?.response?.status;
  if (status >= 400 && status < 500 && ![408, 409, 429].includes(status)) {
    logger.error({ err, provider, response: err.response.data?.message }, 'refund rejected');
    return new RefundRejected(err.response.data?.message ?? 'The provider rejected the refund');
  }
  return gatewayError(provider, err);
};

export const hmacSha512 = (secret: string, data: string | Buffer): string =>
  createHmac('sha512', secret).update(data).digest('hex');
