import { PaymentMethod, Prisma, Refund, RefundDestination, Transaction } from '@prisma/client';
import { CreateRefundInput, ListRefundsQuery } from '../schemas/payment.schema';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import prisma from '../utils/prisma';
import { recordPaymentEvent } from './events';
import { getGateway } from './gateways/gateway.factory';
import { RefundInput, RefundRejected, RefundResult } from './gateways/types';
import { getOrder } from './order.client';

type RefundWithTransaction = Refund & { transaction: Transaction };

const WALLET_CURRENCY = 'NGN';
const SYNC_BATCH_SIZE = 50;

const attemptReference = (refund: Refund) => `RFD-${refund.id}-${refund.attempt}`;

export const toPublicRefund = (refund: RefundWithTransaction) => ({
  id: refund.id,
  reference: refund.transaction.reference,
  orderId: refund.transaction.orderId,
  userId: refund.transaction.userId,
  amount: refund.amount.toNumber(),
  currency: refund.currency,
  destination: refund.destination,
  status: refund.status,
  reason: refund.reason,
  requestedBy: refund.requestedBy,
  createdAt: refund.createdAt,
  updatedAt: refund.updatedAt,
});

/** Full refunds, requested by an administrator. */
export class RefundService {
  async create(input: CreateRefundInput, adminId: string) {
    const transaction = await prisma.transaction.findUnique({ where: { reference: input.reference } });
    if (!transaction) throw new AppError(404, 'Transaction not found');

    const { amount, currency } = this.refundableAmount(transaction);
    const destination = this.resolveDestination(transaction, currency, input.destination);
    await this.assertOrderAllowsRefund(transaction);

    const refund = await prisma.$transaction(async (tx) => {
      // Locks the payment, so that two administrators cannot refund it at once
      await tx.$queryRaw`SELECT "id" FROM "transactions" WHERE "id" = ${transaction.id} FOR UPDATE`;
      const current = await tx.transaction.findUniqueOrThrow({
        where: { id: transaction.id },
        include: { refund: true },
      });
      if (current.refund && current.refund.status !== 'FAILED') {
        throw new AppError(409, `This payment already has a refund (${current.refund.status.toLowerCase()})`);
      }
      if (!current.refund && current.status !== transaction.status) {
        throw new AppError(409, 'The payment changed in the meantime, please try again');
      }

      const data = { amount, currency, destination, reason: input.reason, requestedBy: adminId };
      const created = current.refund
        ? await tx.refund.update({
            where: { id: current.refund.id },
            data: { ...data, status: 'PROCESSING', attempt: { increment: 1 }, externalRef: null },
          })
        : await tx.refund.create({ data: { ...data, transactionId: transaction.id } });

      // A payment under review can no longer complete once its money goes back
      if (current.status === 'PROCESSING') {
        await tx.transaction.update({ where: { id: transaction.id }, data: { status: 'CANCELLED' } });
      }
      // A completed top-up is in the wallet: take it out before returning it to the card
      if (current.status === 'COMPLETED' && transaction.purpose === 'TOP_UP') {
        await this.moveWallet(tx, transaction, created, 'DEBIT', 'Top-up refunded');
        await tx.refund.update({ where: { id: created.id }, data: { walletDebited: true } });
      }
      if (destination === 'WALLET') await this.finish(tx, created.id, 'COMPLETED');
      return tx.refund.findUniqueOrThrow({ where: { id: created.id }, include: { transaction: true } });
    });

    if (destination === 'WALLET') return refund;
    return this.send(refund);
  }

  /** What was really received. This differs from the requested amount for payments under review. */
  private refundableAmount(t: Transaction): { amount: Prisma.Decimal; currency: string } {
    const metadata = (t.metadata ?? {}) as Record<string, unknown>;
    // CANCELLED here means that an earlier refund attempt of a payment under review failed
    if ((t.status === 'PROCESSING' || t.status === 'CANCELLED') && metadata.reviewReason && metadata.receivedAmount) {
      return {
        amount: new Prisma.Decimal(String(metadata.receivedAmount)),
        currency: String(metadata.receivedCurrency),
      };
    }
    if (t.status !== 'COMPLETED' || !t.purpose) throw new AppError(409, 'This transaction cannot be refunded');
    return { amount: t.amount, currency: t.currency };
  }

  private resolveDestination(t: Transaction, currency: string, requested?: RefundDestination): RefundDestination {
    const isGateway = t.paymentMethod !== 'WALLET' && t.paymentMethod !== 'BANK_TRANSFER';
    const canReturn = isGateway && Boolean(getGateway(t.paymentMethod).refund);
    const destination = requested ?? (canReturn ? 'ORIGINAL' : 'WALLET');

    if (destination === 'ORIGINAL' && !canReturn) {
      throw new AppError(400, `${t.paymentMethod} payments can only be refunded to the wallet`);
    }
    if (destination === 'WALLET' && t.status === 'COMPLETED' && t.purpose === 'TOP_UP') {
      throw new AppError(400, 'This top-up is already in the wallet');
    }
    if (destination === 'WALLET' && currency !== WALLET_CURRENCY) {
      throw new AppError(400, `Wallets hold ${WALLET_CURRENCY} only`);
    }
    return destination;
  }

  /** Refuses to pay back an order that is still going to be delivered. */
  private async assertOrderAllowsRefund(t: Transaction) {
    if (t.status !== 'COMPLETED' || t.purpose !== 'ORDER_PAYMENT' || !t.orderId) return;
    let order;
    try {
      order = await getOrder(t.orderId);
    } catch (err) {
      if (err instanceof AppError && err.statusCode === 404) return;
      throw err;
    }
    const paidByAnother = order.paymentReference !== null && order.paymentReference !== t.reference;
    if (order.status !== 'CANCELLED' && !paidByAnother) {
      throw new AppError(409, 'Cancel the order before refunding it', 'ORDER_ACTIVE');
    }
  }

  private async moveWallet(
    tx: Prisma.TransactionClient,
    t: Transaction,
    refund: Refund,
    type: 'DEBIT' | 'REFUND',
    description: string,
  ) {
    if (type === 'DEBIT') {
      const { count } = await tx.wallet.updateMany({
        where: { userId: t.userId, balance: { gte: refund.amount } },
        data: { balance: { decrement: refund.amount } },
      });
      if (count === 0) {
        throw new AppError(409, 'The customer has already spent this top-up', 'INSUFFICIENT_BALANCE');
      }
    } else {
      await tx.wallet.upsert({
        where: { userId: t.userId },
        create: { userId: t.userId, currency: refund.currency, balance: refund.amount },
        update: { balance: { increment: refund.amount } },
      });
    }
    const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: t.userId } });
    await tx.transaction.create({
      data: {
        walletId: wallet.id,
        userId: t.userId,
        type,
        amount: refund.amount,
        currency: refund.currency,
        status: 'COMPLETED',
        paymentMethod: 'WALLET',
        reference: `${attemptReference(refund)}-${type}`,
        orderId: t.orderId,
        description,
      },
    });
  }

  /** Ends a refund exactly once, together with its wallet movement and event. */
  private async finish(tx: Prisma.TransactionClient, id: string, outcome: 'COMPLETED' | 'FAILED') {
    const { count } = await tx.refund.updateMany({ where: { id, status: 'PROCESSING' }, data: { status: outcome } });
    if (count === 0) return;

    const refund = await tx.refund.findUniqueOrThrow({ where: { id }, include: { transaction: true } });
    const { transaction } = refund;
    if (outcome === 'FAILED') {
      if (refund.walletDebited) {
        await this.moveWallet(tx, transaction, refund, 'REFUND', 'Top-up refund failed, money returned');
        await tx.refund.update({ where: { id }, data: { walletDebited: false } });
      }
      return;
    }
    if (refund.destination === 'WALLET') {
      await this.moveWallet(tx, transaction, refund, 'REFUND', `Refund of ${transaction.reference}`);
    }
    await recordPaymentEvent(tx, transaction, 'refunded', {
      type: 'REFUND',
      amount: refund.amount.toFixed(2),
      currency: refund.currency,
      destination: refund.destination,
    });
  }

  private toInput(refund: RefundWithTransaction): RefundInput {
    return {
      refundReference: attemptReference(refund),
      reference: refund.transaction.reference,
      paymentExternalRef: refund.transaction.externalRef,
      refundExternalRef: refund.externalRef,
      amount: refund.amount,
    };
  }

  private async send(refund: RefundWithTransaction) {
    let result: RefundResult;
    try {
      result = await getGateway(refund.transaction.paymentMethod).refund!(this.toInput(refund));
    } catch (err) {
      const rejected = err instanceof RefundRejected;
      // Not configured: nothing was sent
      const notSent = err instanceof AppError && err.code === 'GATEWAY_NOT_CONFIGURED';
      if (rejected || notSent) {
        await prisma.$transaction((tx) => this.finish(tx, refund.id, 'FAILED'));
        throw rejected ? new AppError(502, `Refund rejected: ${err.message}`, 'REFUND_REJECTED') : err;
      }
      // The provider may have made the refund. It stays PROCESSING and sync() finds out.
      logger.error({ err, refundId: refund.id }, 'refund outcome unknown');
      return refund;
    }
    return this.apply(refund.id, result);
  }

  private async apply(id: string, result: RefundResult): Promise<RefundWithTransaction> {
    return prisma.$transaction(async (tx) => {
      if (result.externalRef) {
        await tx.refund.updateMany({ where: { id, status: 'PROCESSING' }, data: { externalRef: result.externalRef } });
      }
      if (result.status !== 'pending') {
        await this.finish(tx, id, result.status === 'success' ? 'COMPLETED' : 'FAILED');
      }
      return tx.refund.findUniqueOrThrow({ where: { id }, include: { transaction: true } });
    });
  }

  /** Asks the provider about one unfinished refund. */
  private async sync(refund: RefundWithTransaction) {
    const gateway = getGateway(refund.transaction.paymentMethod);
    if (!gateway.findRefund) return;
    const result = await gateway.findRefund(this.toInput(refund));
    if (result) await this.apply(refund.id, result);
    // The first request never arrived. Repeating it is safe, because it has the same reference.
    else await this.send(refund);
  }

  /** A webhook said that something changed. */
  async syncByReference(reference: string, method: PaymentMethod) {
    const refund = await prisma.refund.findFirst({
      where: { status: 'PROCESSING', transaction: { reference, paymentMethod: method } },
      include: { transaction: true },
    });
    if (refund) await this.sync(refund);
  }

  /** Background job: follows up on unfinished refunds, the longest unchecked first. */
  async syncPending(olderThanMs = 5 * 60 * 1000) {
    const refunds = await prisma.refund.findMany({
      where: { status: 'PROCESSING', updatedAt: { lt: new Date(Date.now() - olderThanMs) } },
      orderBy: { updatedAt: 'asc' },
      include: { transaction: true },
      take: SYNC_BATCH_SIZE,
    });
    for (const refund of refunds) {
      try {
        await this.sync(refund);
      } catch (err) {
        logger.warn({ err, refundId: refund.id }, 'refund check failed, will retry');
      }
      await prisma.refund.updateMany({
        where: { id: refund.id, status: 'PROCESSING' },
        data: { updatedAt: new Date() },
      });
    }
  }

  /** An administrator read the outcome in the provider's dashboard. */
  async resolve(id: string, outcome: 'COMPLETED' | 'FAILED', adminId: string) {
    const refund = await prisma.refund.findUnique({ where: { id } });
    if (!refund) throw new AppError(404, 'Refund not found');
    if (refund.status !== 'PROCESSING') throw new AppError(409, `Refund is already ${refund.status.toLowerCase()}`);
    logger.info({ refundId: id, outcome, adminId }, 'refund resolved by administrator');
    return this.apply(id, { status: outcome === 'COMPLETED' ? 'success' : 'failed' });
  }

  async list({ status, page, limit }: ListRefundsQuery) {
    const where = { status };
    const [refunds, total] = await Promise.all([
      prisma.refund.findMany({
        where,
        include: { transaction: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.refund.count({ where }),
    ]);
    return {
      refunds: refunds.map(toPublicRefund),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
}
