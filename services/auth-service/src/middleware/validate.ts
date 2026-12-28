import { NextFunction, Request, Response } from 'express';
import { ZodObject } from 'zod';

/** Validates the request and replaces its parts with the parsed values, dropping unknown fields. */
export const validate =
  (schema: ZodObject) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse({ body: req.body, query: req.query, params: req.params });
    if (!result.success) {
      next(result.error);
      return;
    }
    const { body, query, params } = result.data as { body?: any; query?: any; params?: any };
    if (body) req.body = body;
    if (query) req.query = query;
    if (params) req.params = params;
    next();
  };
