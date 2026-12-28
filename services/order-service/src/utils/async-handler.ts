import { NextFunction, Request, RequestHandler, Response } from 'express';

/** Forwards rejected promises to the central error handler. */
export const asyncHandler =
  (handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).catch(next);
  };
