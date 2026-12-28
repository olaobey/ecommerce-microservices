import { Request, Response } from 'express';
import { ListRefundsQuery } from '../schemas/payment.schema';
import { RefundService, toPublicRefund } from '../services/refund.service';

const refundService = new RefundService();

export const createRefund = async (req: Request, res: Response) => {
  const refund = await refundService.create(req.body, req.user!.id);
  // 202: the provider has accepted the refund but not finished it
  res.status(refund.status === 'COMPLETED' ? 200 : 202).json({ status: 'success', data: toPublicRefund(refund) });
};

export const listRefunds = async (req: Request, res: Response) => {
  res.json({ status: 'success', data: await refundService.list(req.query as unknown as ListRefundsQuery) });
};

export const resolveRefund = async (req: Request, res: Response) => {
  const refund = await refundService.resolve(req.params.id, req.body.outcome, req.user!.id);
  res.json({ status: 'success', data: toPublicRefund(refund) });
};
