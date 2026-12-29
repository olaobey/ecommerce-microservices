import { PaymentMethod, Prisma, Transaction } from '@prisma/client';
import { randomUUID } from 'crypto';
import { IncomingHttpHeaders } from 'http';
import { env } from '../config/env';
import { InitializePaymentInput } from '../schemas/payment.schema';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import prisma from '../utils/prisma';
import { recordPaymentEvent } from './events';
import { getGateway } from './gateways/gateway.factory';
import { GatewayResult } from './gateways/types';
import { getOrder } from './order.client';
import { RefundService } from './refund.service';

const CURRENCY = 'NGN';

interface Charge {
  amount: Prisma.Decimal;
  currency: string;
}

export const toPublicTransaction = (t: Transaction) => ({
  reference: t.reference,
  status: t.status,
  type: t.type,
  amount: t.amount.toNumber(),
  currency: t.currency,
  paymentMethod: t.paymentMethod,
  purpose: t.purpose,
  orderId: t.orderId,
  description: t.description,
  createdAt: t.createdAt,
});

export class PaymentService {
  private refunds = new RefundService();

  async initializePayment(userId: string, input: InitializePaymentInput) {
    const charge = await this.resolveCharge(userId, input);
    switch (input.paymentMethod) {
      case 'WALLET':
        return this.payWithWallet(userId, input, charge);
      case 'BANK_TRANSFER':
        return this.startBankTransfer(userId, input, charge);
      default:
        return this.startGatewayPayment(userId, input, charge);
    }
  }

  /** Decides what to charge. For orders this comes from the order service, never from the client. */
  private async resolveCharge(userId: string, input: InitializePaymentInput): Promise<Charge> {
    if (input.purpose === 'TOP_UP') {
      return { amount: new Prisma.Decimal(input.amount!), currency: CURRENCY };
    }
    const order = await getOrder(input.orderId!);
    // The same answer as for an unknown order, so that order IDs cannot be probed
    if (order.userId !== userId) throw new AppError(404, 'Order not found');
    if (order.status !== 'PENDING') throw new AppError(409, 'This order is not awaiting payment');

    const amount = new Prisma.Decimal(order.totalAmount);
    if (input.amount !== undefined && !amount.eq(input.amount)) {
      throw new AppError(400, 'Amount does not match the order total', 'AMOUNT_MISMATCH');
    }
    return { amount, currency: order.currency };
  }

  private newTransaction(userId: string, input: InitializePaymentInput, charge: Charge, reference: string) {
    return {
      userId,
      reference,
      amount: charge.amount,
      currency: charge.currency,
      paymentMethod: input.paymentMethod,
      purpose: input.purpose,
      orderId: input.orderId,
      email: input.email,
      metadata: input.metadata ?? {},
      description: input.purpose === 'TOP_UP' ? 'Wallet top-up' : `Payment for order ${input.orderId}`,
    };
  }

  private async startGatewayPayment(userId: string, input: InitializePaymentInput, charge: Charge) {
    const gateway = getGateway(input.paymentMethod);
    const prefix = { PAYSTACK: 'PSK', FLUTTERWAVE: 'FLW', INTERSWITCH: 'ISW' }[gateway.name as string];

    // Saved first, so that a webhook can never arrive for an unknown payment
    const transaction = await prisma.transaction.create({
      data: { ...this.newTransaction(userId, input, charge, `${prefix}-${randomUUID()}`), type: 'CREDIT' },
    });
    try {
      const checkout = await gateway.initialize({
        reference: transaction.reference,
        ...charge,
        email: input.email,
        description: transaction.description ?? undefined,
      });
      return { reference: transaction.reference, ...checkout };
    } catch (err) {
      await prisma.transaction.update({ where: { id: transaction.id }, data: { status: 'FAILED' } });
      throw err;
    }
  }

  private async payWithWallet(userId: string, input: InitializePaymentInput, charge: Charge) {
    // One reference per order: the unique index makes a double payment impossible
    const reference = `WLT-${input.orderId}`;
    try {
      await prisma.$transaction(async (tx) => {
        const transaction = await tx.transaction.create({
          data: {
            ...this.newTransaction(userId, input, charge, reference),
            type: 'DEBIT',
            status: 'COMPLETED',
          },
        });
        // Check and debit are one statement, so parallel payments cannot overspend
        const { count } = await tx.wallet.updateMany({
          where: { userId, currency: charge.currency, balance: { gte: charge.amount } },
          data: { balance: { decrement: charge.amount } },
        });
        if (count === 0) throw new AppError(400, 'Insufficient wallet balance', 'INSUFFICIENT_BALANCE');

        const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId } });
        await tx.transaction.update({ where: { id: transaction.id }, data: { walletId: wallet.id } });
        await recordPaymentEvent(tx, transaction, 'success');
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw new AppError(409, 'This order has already been paid');
      throw err;
    }
    return { reference, status: 'success', message: 'Payment completed successfully using wallet balance' };
  }

  private async startBankTransfer(userId: string, input: InitializePaymentInput, charge: Charge) {
    if (!env.BANK_NAME || !env.BANK_ACCOUNT_NUMBER || !env.BANK_ACCOUNT_NAME) {
      throw new AppError(503, 'Bank transfers are not configured', 'GATEWAY_NOT_CONFIGURED');
    }
    const { reference } = await prisma.transaction.create({
      data: { ...this.newTransaction(userId, input, charge, `BNK-${randomUUID()}`), type: 'CREDIT' },
    });
    return {
      reference,
      amount: charge.amount.toNumber(),
      currency: charge.currency,
      message: 'Please transfer to the bank account below and use the reference as the narration.',
      bankDetails: {
        bankName: env.BANK_NAME,
        accountNumber: env.BANK_ACCOUNT_NUMBER,
        accountName: env.BANK_ACCOUNT_NAME,
      },
    };
  }

  async verifyPayment(reference: string, user: Express.User) {
    const transaction = await prisma.transaction.findUnique({ where: { reference } });
    if (!transaction || (transaction.userId !== user.id && user.role !== 'ADMIN')) {
      throw new AppError(404, 'Transaction not found');
    }
    const external = transaction.paymentMethod !== 'WALLET' && transaction.paymentMethod !== 'BANK_TRANSFER';
    const settled = transaction.status === 'COMPLETED' || transaction.status === 'CANCELLED';
    if (settled || !external) return transaction;

    const result = await getGateway(transaction.paymentMethod).verify(reference, transaction.amount);
    return (await this.settle(transaction.paymentMethod, { ...result, reference })) ?? transaction;
  }

  async handleWebhook(gatewayName: string, rawBody: Buffer, headers: IncomingHttpHeaders) {
    const gateway = getGateway(gatewayName.toUpperCase());
    const event = gateway.parseWebhook(rawBody, headers);
    if (!event) return;
    if (event.type === 'refund') {
      await this.refunds.syncByReference(event.reference, gateway.name);
      return;
    }

    const transaction = await prisma.transaction.findUnique({ where: { reference: event.reference } });
    if (!transaction || transaction.paymentMethod !== gateway.name) {
      logger.warn({ reference: event.reference, gateway: gateway.name }, 'webhook for an unknown transaction');
      return;
    }
    if (transaction.status === 'COMPLETED') return;
    const result = event.payment ?? (await gateway.verify(event.reference, transaction.amount));
    await this.settle(gateway.name, { ...result, reference: event.reference });
  }

  /**
   * The only place where a pending payment is completed or failed. The status change,
   * wallet credit and event are committed together, and the conditional update lets
   * exactly one caller through, however many webhooks and verifications race.
   */
  async settle(
    method: PaymentMethod,
    result: GatewayResult,
    extraMetadata: Record<string, string> = {},
  ): Promise<Transaction | null> {
    return prisma.$transaction(async (tx) => {
      const transaction = await tx.transaction.findUnique({ where: { reference: result.reference } });
      if (!transaction || transaction.paymentMethod !== method) return null;
      if (result.status === 'pending') return transaction;

      const metadata = { ...(transaction.metadata as object), ...extraMetadata };

      if (result.status === 'failed') {
        const { count } = await tx.transaction.updateMany({
          where: { id: transaction.id, status: 'PENDING' },
          data: { status: 'FAILED', metadata },
        });
        const updated = await tx.transaction.findUniqueOrThrow({ where: { id: transaction.id } });
        if (count === 1) await recordPaymentEvent(tx, updated, 'failed');
        return updated;
      }

      if (!result.amount || result.amount.lt(transaction.amount) || result.currency !== transaction.currency) {
        logger.error(
          { reference: transaction.reference, paid: result.amount?.toFixed(2), currency: result.currency },
          'amount received does not match the transaction, manual review needed',
        );
        await tx.transaction.updateMany({
          where: { id: transaction.id, status: { in: ['PENDING', 'PROCESSING', 'FAILED'] } },
          data: {
            status: 'PROCESSING',
            externalRef: result.externalRef,
            metadata: {
              ...metadata,
              reviewReason: 'AMOUNT_MISMATCH',
              receivedAmount: result.amount?.toFixed(2) ?? null,
              receivedCurrency: result.currency ?? null,
            },
          },
        });
        return tx.transaction.findUniqueOrThrow({ where: { id: transaction.id } });
      }

      const { count } = await tx.transaction.updateMany({
        // A payment first reported as failed can still succeed later
        where: { id: transaction.id, status: { in: ['PENDING', 'PROCESSING', 'FAILED'] } },
        data: { status: 'COMPLETED', externalRef: result.externalRef, metadata },
      });
      if (count === 1) {
        if (transaction.purpose === 'TOP_UP') {
          const wallet = await tx.wallet.upsert({
            where: { userId: transaction.userId },
            create: { userId: transaction.userId, currency: transaction.currency, balance: transaction.amount },
            update: { balance: { increment: transaction.amount } },
          });
          await tx.transaction.update({ where: { id: transaction.id }, data: { walletId: wallet.id } });
        }
        await recordPaymentEvent(tx, transaction, 'success');
      }
      return tx.transaction.findUniqueOrThrow({ where: { id: transaction.id } });
    });
  }

  /** Administrator decision on a bank transfer. */
  async resolveBankTransfer(reference: string, adminId: string, decision: 'confirm' | 'reject', reason?: string) {
    const transaction = await prisma.transaction.findUnique({ where: { reference } });
    if (!transaction || transaction.paymentMethod !== 'BANK_TRANSFER') {
      throw new AppError(404, 'Bank transfer not found');
    }
    if (transaction.status !== 'PENDING') {
      throw new AppError(409, `Transaction is already ${transaction.status.toLowerCase()}`);
    }
    const now = new Date().toISOString();
    const updated = await this.settle(
      'BANK_TRANSFER',
      {
        reference,
        status: decision === 'confirm' ? 'success' : 'failed',
        amount: transaction.amount,
        currency: transaction.currency,
      },
      decision === 'confirm'
        ? { confirmedBy: adminId, confirmedAt: now }
        : { rejectedBy: adminId, rejectedAt: now, rejectionReason: reason ?? 'No reason provided' },
    );
    return updated!;
  }

  async getPendingTransfers(page: number, limit: number) {
    const where: Prisma.TransactionWhereInput = { paymentMethod: 'BANK_TRANSFER', status: 'PENDING' };
    const [transactions, total] = await Promise.all([
      prisma.transaction.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { createdAt: 'desc' } }),
      prisma.transaction.count({ where }),
    ]);
    return {
      transactions: transactions.map((t) => ({ ...toPublicTransaction(t), userId: t.userId })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
}
