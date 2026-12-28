import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export const notFound = (_req: Request, res: Response) => {
  res.status(404).json({ status: 'error', message: 'Route not found' });
};

/** The single place where errors become HTTP responses. Unknown errors never leak details. */
export const errorHandler = (err: any, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);

  if (err instanceof ZodError) {
    return res.status(400).json({ status: 'error', message: 'Validation failed', errors: err.issues });
  }
  if (err instanceof AppError) {
    if (err.statusCode >= 500) logger.error({ err }, 'request failed');
    return res.status(err.statusCode).json({ status: 'error', message: err.message, code: err.code });
  }
  if (err?.code === 'P2002') {
    return res.status(409).json({ status: 'error', message: 'Resource already exists' });
  }
  if (err?.code === 'P2025') {
    return res.status(404).json({ status: 'error', message: 'Resource not found' });
  }
  if (err?.code === 'P2003') {
    return res.status(400).json({ status: 'error', message: 'Referenced resource does not exist or is in use' });
  }
  // Errors raised by Express itself, such as malformed JSON or an oversized body
  if (err?.expose === true && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ status: 'error', message: 'Invalid request' });
  }

  logger.error({ err }, 'unhandled error');
  return res.status(500).json({ status: 'error', message: 'Server error' });
};
