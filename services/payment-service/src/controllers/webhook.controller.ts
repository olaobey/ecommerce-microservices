import { Request, Response } from 'express';
import { PaymentService } from '../services/payment.service';
import { AppError } from '../utils/errors';

const paymentService = new PaymentService();

/** Answers 200 only once the event is stored. Any other status makes the provider send it again. */
export const handleWebhook = async (req: Request, res: Response) => {
  if (!Buffer.isBuffer(req.body)) throw new AppError(400, 'Invalid request');
  await paymentService.handleWebhook(req.params.gateway, req.body, req.headers);
  res.status(200).json({ status: 'success' });
};
