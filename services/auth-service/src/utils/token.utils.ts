import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { env } from '../config/env';

export const CODE_TTL_MINUTES = 15;
export const MAX_CODE_ATTEMPTS = 5;

/** Generates an unpredictable 6-digit code. */
export const generateCode = (): string => randomInt(100000, 1000000).toString();

/**
 * Codes have few possible values, so a plain hash could be reversed instantly by
 * anyone who reads the database. A keyed hash cannot.
 */
export const hashCode = (code: string): string => createHmac('sha256', env.JWT_SECRET).update(code).digest('hex');

export const codeMatches = (code: string, storedHash: string): boolean => {
  const actual = Buffer.from(hashCode(code));
  const expected = Buffer.from(storedHash);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
};

export const codeExpiry = (): Date => new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000);
