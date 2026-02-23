import prisma from '../utils/prisma';
import { Prisma } from '@prisma/client';
const { Decimal } = Prisma;
import { BankTransferInput } from '../types/payment.types';

export class BankTransferService {
  /**
   * Record bank transfer payment
   */
  async recordBankTransfer(userId: string, data: BankTransferInput) {
    // Check for duplicate reference
    const existingTransaction = await prisma.transaction.findUnique({
      where: { reference: data.reference },
    });

    if (existingTransaction) {
      throw new Error('Transaction with this reference already exists');
    }

    // Create pending transaction
    const transaction = await prisma.transaction.create({
      data: {
        userId,
        type: 'CREDIT',
        amount: new Decimal(data.amount),
        currency: 'NGN',
        status: 'PENDING',
        paymentMethod: 'BANK_TRANSFER',
        reference: data.reference,
        description: 'Bank transfer payment',
        metadata: {
          accountNumber: data.accountNumber,
          accountName: data.accountName,
          bankName: data.bankName,
        },
      },
    });

    return {
      transaction,
      message: 'Bank transfer recorded. Awaiting admin confirmation.',
    };
  }

  /**
   * Confirm bank transfer (Admin only)
   */
  async confirmBankTransfer(reference: string, adminId: string) {
    const transaction = await prisma.transaction.findUnique({
      where: { reference },
    });

    if (!transaction) {
      throw new Error('Transaction not found');
    }

    if (transaction.paymentMethod !== 'BANK_TRANSFER') {
      throw new Error('Not a bank transfer transaction');
    }

    if (transaction.status !== 'PENDING') {
      throw new Error(`Transaction is already ${transaction.status.toLowerCase()}`);
    }

    // Update transaction to completed
    const updatedTransaction = await prisma.transaction.update({
      where: { id: transaction.id },
      data: {
        status: 'COMPLETED',
        metadata: {
          ...(transaction.metadata as object || {}),
          confirmedBy: adminId,
          confirmedAt: new Date().toISOString(),
        },
      },
    });

    // Credit user's wallet if they have one
    const wallet = await prisma.wallet.findUnique({
      where: { userId: transaction.userId },
    });

    if (wallet) {
      // Create a PaymentService instance to handle the successful payment logic
      const { PaymentService } = require('./payment.service');
      const paymentService = new PaymentService();
      await paymentService.processPaymentUpdate(updatedTransaction, 'success');
    }

    return {
      transaction: updatedTransaction,
      message: 'Bank transfer confirmed successfully',
    };
  }

  /**
   * Reject bank transfer (Admin only)
   */
  async rejectBankTransfer(reference: string, adminId: string, reason?: string) {
    const transaction = await prisma.transaction.findUnique({
      where: { reference },
    });

    if (!transaction) {
      throw new Error('Transaction not found');
    }

    if (transaction.paymentMethod !== 'BANK_TRANSFER') {
      throw new Error('Not a bank transfer transaction');
    }

    if (transaction.status !== 'PENDING') {
      throw new Error(`Transaction is already ${transaction.status.toLowerCase()}`);
    }

    // Update transaction to failed
    const updatedTransaction = await prisma.transaction.update({
      where: { id: transaction.id },
      data: {
        status: 'FAILED',
        metadata: {
          ...(transaction.metadata as object || {}),
          rejectedBy: adminId,
          rejectedAt: new Date().toISOString(),
          rejectionReason: reason || 'No reason provided',
        },
      },
    });

    // Send failed email
    const { PaymentService } = require('./payment.service');
    const paymentService = new PaymentService();
    await paymentService.processPaymentUpdate(updatedTransaction, 'failed');

    return {
      transaction: updatedTransaction,
      message: 'Bank transfer rejected',
    };
  }

  /**
   * Get pending bank transfers (Admin only)
   */
  async getPendingTransfers(page: number = 1, limit: number = 20) {
    const skip = (page - 1) * limit;

    const [transactions, total] = await Promise.all([
      prisma.transaction.findMany({
        where: {
          paymentMethod: 'BANK_TRANSFER',
          status: 'PENDING',
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.transaction.count({
        where: {
          paymentMethod: 'BANK_TRANSFER',
          status: 'PENDING',
        },
      }),
    ]);

    return {
      transactions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
