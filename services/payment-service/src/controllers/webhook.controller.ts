import { Request, Response } from 'express';
import { env } from '../config/env';
import { PaymentService } from '../services/payment.service';
import { AppError } from '../utils/errors';

const paymentService = new PaymentService();

/** Answers 200 only once the event is stored. Any other status makes the provider send it again. */
export const handleWebhook = async (req: Request, res: Response) => {
  if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Invalid request');
  await paymentService.handleWebhook(req.params.gateway, req.body, req.headers);
  res.status(200).json({ status: 'success' });
};

/**
 * Interswitch sends the customer's browser back with a form POST, which a frontend cannot
 * receive. Nothing in it is trusted: the frontend verifies the payment as usual.
 */
export const interswitchReturn = (req: Request, res: Response) => {
  const reference = typeof req.body?.txnref === 'string' ? req.body.txnref : '';
  res.redirect(303, `${env.FRONTEND_URL}/payment/verify?${new URLSearchParams({ reference })}`);
};
