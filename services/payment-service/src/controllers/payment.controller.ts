import { Request, Response } from 'express';
import { PaymentService, toPublicTransaction } from '../services/payment.service';

const paymentService = new PaymentService();

export const initializePayment = async (req: Request, res: Response) => {
  const data = await paymentService.initializePayment(req.user!.id, req.body);
  res.status(200).json({ status: 'success', data });
};

export const verifyPayment = async (req: Request, res: Response) => {
  const transaction = await paymentService.verifyPayment(req.params.reference, req.user!);
  const data = toPublicTransaction(transaction);
  if (transaction.status === 'COMPLETED') {
    res.status(200).json({ status: 'success', message: 'Payment verified', data });
  } else if (transaction.status === 'FAILED' || transaction.status === 'CANCELLED') {
    res.status(400).json({ status: 'error', message: 'Payment failed', data });
  } else {
    res.status(202).json({ status: 'pending', message: 'Payment is not completed yet', data });
  }
};

export const confirmBankTransfer = async (req: Request, res: Response) => {
  const transaction = await paymentService.resolveBankTransfer(req.body.reference, req.user!.id, 'confirm');
  res.json({ status: 'success', data: toPublicTransaction(transaction) });
};

export const rejectBankTransfer = async (req: Request, res: Response) => {
  const { reference, reason } = req.body;
  const transaction = await paymentService.resolveBankTransfer(reference, req.user!.id, 'reject', reason);
  res.json({ status: 'success', data: toPublicTransaction(transaction) });
};

export const getPendingTransfers = async (req: Request, res: Response) => {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  res.json({ status: 'success', data: await paymentService.getPendingTransfers(page, limit) });
};
