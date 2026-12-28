import { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

const claimsSchema = z.object({ id: z.string().min(1), role: z.enum(['USER', 'ADMIN']) });

/** Requires a valid access token. */
export const protect: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new AppError(401, 'Not authorized'));
  }
  try {
    req.user = claimsSchema.parse(jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }));
  } catch {
    return next(new AppError(401, 'Not authorized'));
  }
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
