import { Prisma } from '@prisma/client';
import { WalletAdjustmentInput } from '../schemas/payment.schema';
import { AppError } from '../utils/errors';
import prisma from '../utils/prisma';
import { recordPaymentEvent } from './events';
import { toPublicTransaction } from './payment.service';

const CURRENCY = 'NGN';

export class WalletService {
  /** Returns the user's wallet, creating an empty one on first use. */
  async getOrCreateWallet(userId: string) {
    const wallet = await prisma.wallet.upsert({
      where: { userId },
      create: { userId, currency: CURRENCY },
      update: {},
    });
    return { balance: wallet.balance.toNumber(), currency: wallet.currency };
  }

  creditWallet(input: WalletAdjustmentInput, adminId: string) {
    return this.adjust('CREDIT', input, adminId);
  }

  debitWallet(input: WalletAdjustmentInput, adminId: string) {
    return this.adjust('DEBIT', input, adminId);
  }

  private async adjust(type: 'CREDIT' | 'DEBIT', input: WalletAdjustmentInput, adminId: string) {
    const { userId, reference, description } = input;
    const amount = new Prisma.Decimal(input.amount);
    try {
      return await prisma.$transaction(async (tx) => {
        const wallet = await tx.wallet.upsert({
          where: { userId },
          create: { userId, currency: CURRENCY },
          update: {},
        });
        const transaction = await tx.transaction.create({
          data: {
            walletId: wallet.id,
            userId,
            type,
            amount,
            currency: wallet.currency,
            status: 'COMPLETED',
            paymentMethod: 'WALLET',
            reference,
            description: description ?? `Wallet ${type.toLowerCase()}`,
            metadata: { adjustedBy: adminId },
          },
        });
        const { count } = await tx.wallet.updateMany({
          where: { id: wallet.id, ...(type === 'DEBIT' && { balance: { gte: amount } }) },
          data: { balance: type === 'CREDIT' ? { increment: amount } : { decrement: amount } },
        });
        if (count === 0) throw new AppError(400, 'Insufficient wallet balance', 'INSUFFICIENT_BALANCE');

        await recordPaymentEvent(tx, transaction, 'success');
        const updated = await tx.wallet.findUniqueOrThrow({ where: { id: wallet.id } });
        return {
          transaction: toPublicTransaction(transaction),
          wallet: { balance: updated.balance.toNumber(), currency: updated.currency },
        };
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw new AppError(409, 'Transaction with this reference already exists');
      throw err;
    }
  }

  async getTransactions(userId: string, page: number, limit: number) {
    const [transactions, total] = await Promise.all([
      prisma.transaction.findMany({
        where: { userId },
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.transaction.count({ where: { userId } }),
    ]);
    return {
      transactions: transactions.map(toPublicTransaction),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
}
