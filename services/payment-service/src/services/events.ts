import { Prisma, Transaction } from '@prisma/client';
import { randomUUID } from 'crypto';
import { currentRequestId } from '../utils/context';

/** Saves a payment event inside the caller's transaction. The outbox publisher sends it to Kafka. */
export const recordPaymentEvent = async (
  tx: Prisma.TransactionClient,
  transaction: Transaction,
  status: 'success' | 'failed' | 'refunded',
  overrides: Record<string, string> = {},
) => {
  const id = randomUUID();
  await tx.outboxEvent.create({
    data: {
      id,
      topic: `payment.${status}`,
      key: transaction.orderId ?? transaction.userId,
      payload: {
        eventId: id,
        requestId: currentRequestId() ?? null,
        status,
        transactionId: transaction.id,
        reference: transaction.reference,
        userId: transaction.userId,
        type: transaction.type,
        paymentMethod: transaction.paymentMethod,
        purpose: transaction.purpose,
        orderId: transaction.orderId,
        amount: transaction.amount.toFixed(2),
        currency: transaction.currency,
        email: transaction.email,
        ...overrides,
      },
    },
  });
};
