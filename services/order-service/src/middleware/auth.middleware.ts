import { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import redis from '../utils/redis';

const claimsSchema = z.object({
  id: z.string().min(1),
  role: z.enum(['USER', 'ADMIN']),
  iat: z.number(),
  iatMs: z.number().optional(),
});

/**
 * The auth service stores the moment of a password reset or "log out everywhere".
 * Tokens issued before it are refused. If Redis is down the token is accepted:
 * access tokens are short-lived and refreshing always checks the database.
 */
const isRevoked = async (userId: string, issuedAt: number): Promise<boolean> => {
  try {
    const revokedAt = await redis.get(`auth:revoked:${userId}`);
    return revokedAt !== null && issuedAt <= Number(revokedAt);
  } catch (err) {
    logger.warn({ err }, 'token revocation check skipped');
    return false;
  }
};

/** Requires a valid access token. */
export const protect: RequestHandler = async (req: Request, _res: Response, next: NextFunction) => {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new AppError(401, 'Not authorized'));
  }
  let claims: z.infer<typeof claimsSchema>;
  try {
    claims = claimsSchema.parse(jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }));
  } catch {
    return next(new AppError(401, 'Not authorized'));
  }
  if (await isRevoked(claims.id, claims.iatMs ?? claims.iat * 1000)) {
    return next(new AppError(401, 'Not authorized'));
  }
  req.user = { id: claims.id, role: claims.role };
  return next();
};

/** Requires one of the given roles. Use after `protect`. */
export const restrictTo =
  (...roles: Array<'USER' | 'ADMIN'>): RequestHandler =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError(403, 'You do not have permission to perform this action'));
    }
    return next();
  };
