import { Request, Response } from 'express';
import { WalletService } from '../services/wallet.service';

const walletService = new WalletService();

export const getWallet = async (req: Request, res: Response) => {
  res.json({ status: 'success', data: await walletService.getOrCreateWallet(req.user!.id) });
};

export const getWalletTransactions = async (req: Request, res: Response) => {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  res.json({ status: 'success', data: await walletService.getTransactions(req.user!.id, page, limit) });
};

export const creditWallet = async (req: Request, res: Response) => {
  res.json({ status: 'success', data: await walletService.creditWallet(req.body, req.user!.id) });
};

export const debitWallet = async (req: Request, res: Response) => {
  res.json({ status: 'success', data: await walletService.debitWallet(req.body, req.user!.id) });
};
