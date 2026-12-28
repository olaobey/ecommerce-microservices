import { createHash, timingSafeEqual } from 'crypto';
import { RequestHandler } from 'express';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Allows only other services holding the shared token. These routes are not proxied by the gateway. */
export const requireInternal: RequestHandler = (req, _res, next) => {
  const token = req.header('x-internal-token') ?? '';
  if (!timingSafeEqual(digest(token), digest(env.INTERNAL_SERVICE_TOKEN))) {
    return next(new AppError(401, 'Not authorized'));
  }
  return next();
};
