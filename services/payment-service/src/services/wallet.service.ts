import prisma from '../utils/prisma';
import { Prisma } from '@prisma/client';
const { Decimal } = Prisma;
import { CreditWalletInput, DebitWalletInput, CreateWalletInput } from '../types/payment.types';
import { emitEvent } from '../utils/kafka';

export class WalletService {
  /**
   * Create a new wallet for a user
   */
  async createWallet(data: CreateWalletInput) {
    const existingWallet = await prisma.wallet.findUnique({
      where: { userId: data.userId },
    });

    if (existingWallet) {
      throw new Error('Wallet already exists for this user');
    }

    const wallet = await prisma.wallet.create({
      data: {
        userId: data.userId,
        currency: data.currency || 'NGN',
        balance: new Decimal(0),
      },
    });

    return wallet;
  }

  /**
   * Get wallet by user ID
   */
  async getWalletByUserId(userId: string) {
    const wallet = await prisma.wallet.findUnique({
      where: { userId },
      include: {
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    return wallet;
  }

  /**
   * Get wallet balance
   */
  async getBalance(userId: string) {
    const wallet = await prisma.wallet.findUnique({
      where: { userId },
      select: { balance: true, currency: true },
    });

    if (!wallet) {
      throw new Error('Wallet not found');
    }

    return {
      balance: wallet.balance.toNumber(),
      currency: wallet.currency,
    };
  }

  /**
   * Credit wallet (add funds)
   */
  async creditWallet(data: CreditWalletInput) {
    const wallet = await prisma.wallet.findUnique({
      where: { userId: data.userId },
    });

    if (!wallet) {
      throw new Error('Wallet not found');
    }

    // Check for duplicate reference
    const existingTransaction = await prisma.transaction.findUnique({
      where: { reference: data.reference },
    });

    if (existingTransaction) {
      throw new Error('Transaction with this reference already exists');
    }

    // Use transaction to ensure atomicity
    const result = await prisma.$transaction(async (tx) => {
      // Create transaction record
      const transaction = await tx.transaction.create({
        data: {
          walletId: wallet.id,
          userId: data.userId,
          type: 'CREDIT',
          amount: new Decimal(data.amount),
          currency: wallet.currency,
          status: 'COMPLETED',
          paymentMethod: 'WALLET',
          reference: data.reference,
          description: data.description || 'Wallet credit',
        },
      });

      // Update wallet balance
      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          balance: {
            increment: new Decimal(data.amount),
          },
        },
      });

      return { transaction, wallet: updatedWallet };
    });

    // Send success email
    const { PaymentService } = require('./payment.service');
    const paymentService = new PaymentService();
    await paymentService.processPaymentUpdate(result.transaction, 'success');

    return result;
  }

  /**
   * Debit wallet (remove fun             
   * 
   * 
   * 
   * 
   * 
   * 
   * 
   * 
   
  
  async debitWallet(data: DebitWalletInput) {
    const wallet = await prisma.wallet.findUnique({
      where: { userId: data.userId },
    });

    if (!wallet) {
      throw new Error('Wallet not found');
    }

    // Check sufficient balance
    if (wallet.balance.toNumber() < data.amount) {
      throw new Error('Insufficient wallet balance');
    }

    // Check for duplicate reference
    const existingTransaction = await prisma.transaction.findUnique({
      where: { reference: data.reference },
    });

    if (existingTransaction) {
      throw new Error('Transaction with this reference already exists');
    }

    // Use transaction to ensure atomicity
    const result = await prisma.$transaction(async (tx) => {
      // Create transaction record
      const transaction = await tx.transaction.create({
        data: {
          walletId: wallet.id,
          userId: data.userId,
          type: 'DEBIT',
          amount: new Decimal(data.amount),
          currency: wallet.currency,
          status: 'COMPLETED',
          paymentMethod: 'WALLET',
          reference: data.reference,
          description: data.description || 'Wallet debit',
        },
      });

      // Update wallet balance
      const updatedWallet = await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          balance: {
            decrement: new Decimal(data.amount),
          },
        },
      });

      return { transaction, wallet: updatedWallet };
    });

    // Send success email
    const { PaymentService } = require('./payment.service');
    const paymentService = new PaymentService();
    await paymentService.processPaymentUpdate(result.transaction, 'success');

    return result;
  }

  /**
   * Get wallet transactions
   */
  async getTransactions(userId: string, page: number = 1, limit: number = 20) {
    const skip = (page - 1) * limit;

    const [transactions, total] = await Promise.all([
      prisma.transaction.findMany({
        where: { userId },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.transaction.count({ where: { userId } }),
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
