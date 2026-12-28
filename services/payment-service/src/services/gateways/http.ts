import axios from 'axios';
import { timingSafeEqual } from 'crypto';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';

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
