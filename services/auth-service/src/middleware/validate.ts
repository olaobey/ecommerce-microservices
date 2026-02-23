import { Request, Response, NextFunction } from 'express';
import { AnyZodObject, ZodError } from 'zod';

export const validate = (schema: AnyZodObject) =>
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse({
        body: req.body,
        query: req.query,
        params: req.params,
      });

      // Update request object with parsed (and potentially transformed) data
      req.body = parsed.body;
      req.query = parsed.query;
      req.params = parsed.params;

      next();
      return;
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          status: 'error',
          message: 'Validation failed',
          errors: error.errors,
        });
      }
      return res.status(400).json({ status: 'error', message: 'Invalid request' });
    }
  };
