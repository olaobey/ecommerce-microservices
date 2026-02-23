import { PaymentMethod, Transaction } from '@prisma/client';
import { PaymentGatewayFactory } from './gateways/gateway.factory';
import prisma from '../utils/prisma';
import axios from 'axios';
import { PaymentPurpose } from '../types/payment.types';
import { Decimal } from '@prisma/client/runtime/library';
import { emitEvent } from '../utils/kafka';
import redis, { cache } from '../utils/redis';

const ORDER_SERVICE_URL = process.env.ORDER_SERVICE_URL || 'http://localhost:3003/api/orders';

export class PaymentService {
  /**
   * Initialize payment using a specific gateway or method
   */
  async initializePayment(userId: string, email: string, amount: number, method: PaymentMethod, purpose: PaymentPurpose, orderId?: string, metadata?: any) {
    if (method === PaymentMethod.WALLET) {
      return await this.payWithWallet(userId, amount, orderId, metadata);
    }

    if (method === PaymentMethod.BANK_TRANSFER) {
      return await this.initializeBankTransfer(userId, amount, metadata);
    }

    const gateway = PaymentGatewayFactory.getGateway(method);
    const result = await gateway.initializePayment(userId, amount, email, {
      ...metadata,
      purpose,
      orderId,
    });

    // Ensure the transaction created by the gateway has the purpose and orderId in metadata
    await prisma.transaction.update({
      where: { reference: result.reference },
      data: {
        metadata: {
          ...(metadata || {}),
          purpose,
          orderId,
        },
      },
    });

    return result;
  }

  /**
   * Handle wallet payment (direct debit)
   */
  private async payWithWallet(userId: string, amount: number, orderId?: string, metadata?: any) {
    if (!orderId) {
      throw new Error('Order ID is required for wallet payments');
    }

    const reference = `WLT-${Date.now()}-${Math.random().toString(36).substring(7)}`;

    const result = await prisma.$transaction(async (tx) => {
      const wallet = await tx.wallet.findUnique({
        where: { userId },
      });

      if (!wallet) {
        throw new Error('Wallet not found');
      }

      if (wallet.balance.toNumber() < amount) {
        throw new Error('Insufficient wallet balance');
      }

      const transaction = await tx.transaction.create({
        data: {
          userId,
          walletId: wallet.id,
          type: 'DEBIT',
          amount: new Decimal(amount),
          currency: wallet.currency,
          status: 'COMPLETED',
          paymentMethod: PaymentMethod.WALLET,
          reference,
          description: `Payment for order ${orderId}`,
          metadata: {
            ...metadata,
            purpose: PaymentPurpose.ORDER_PAYMENT,
            orderId,
          },
        },
      });

      await tx.wallet.update({
        where: { id: wallet.id },
        data: {
          balance: { decrement: new Decimal(amount) },
        },
      });

      return transaction;
    });

    await this.handleSuccessfulPayment(result);

    return {
      reference,
      status: 'success',
      message: 'Payment completed successfully using wallet balance',
    };
  }

  /**
   * Handle bank transfer initialization (placeholder for recording)
   */
  private async initializeBankTransfer(userId: string, amount: number, metadata?: any) {
     // This would normally return bank details for the user to pay to
     // For now, it just returns a reference
     return {
       reference: `BNK-${Date.now()}`,
       message: 'Please transfer to the provided bank account and use this reference.',
       bankDetails: {
         bankName: 'Test Bank',
         accountNumber: '1234567890',
         accountName: 'E-commerce Services',
       }
     };
  }

  /**
   * Verify payment by reference
   */
  async verifyPayment(reference: string) {
    const transaction = await prisma.transaction.findUnique({
      where: { reference },
    });

    if (!transaction) {
      throw new Error('Transaction not found');
    }

    if (transaction.status === 'COMPLETED') {
        return { status: 'success' as const, message: 'Payment already verified', transaction, data: null };
    }

    // Check Redis for temporary status if needed (optional optimization)
    const cachedStatus = await cache.get(`tx_status:${reference}`);
    if (cachedStatus === 'COMPLETED') {
      return { status: 'success' as const, message: 'Payment verified (from cache)', transaction, data: null };
    }

    const gateway = PaymentGatewayFactory.getGateway(transaction.paymentMethod);
    const response = await gateway.verifyPayment(reference);

    if (response.status === 'success' && response.transaction) {
      await this.handleSuccessfulPayment(response.transaction);
      // Cache the success status
      await cache.set(`tx_status:${reference}`, 'COMPLETED', 300); // 5 mins
    }

    return response;
  }

  /**
   * Handle gateway webhook
   */
  async handleGatewayWebhook(method: PaymentMethod, payload: any, signature?: string) {
    const gateway = PaymentGatewayFactory.getGateway(method);
    const response = await gateway.handleWebhook(payload, signature);

    if (response.transaction) {
      await this.processPaymentUpdate(response.transaction, response.status);
    }

    return response;
  }

  /**
   * Central logic for handling any payment status update
   */
  async processPaymentUpdate(transaction: Transaction, status: 'success' | 'failed' | 'pending') {
    const metadata = transaction.metadata as any;
    const purpose = metadata?.purpose as PaymentPurpose;

    if (status === 'success') {
      if (purpose === PaymentPurpose.TOP_UP) {
        await this.creditWallet(transaction.userId, transaction.amount);
      }
    }

    // Emit Kafka event instead of direct HTTP calls
    await emitEvent(`payment.${status}`, {
      transactionId: transaction.id,
      userId: transaction.userId,
      amount: transaction.amount.toNumber(),
      currency: transaction.currency,
      status,
      reference: transaction.reference,
      type: transaction.type,
      paymentMethod: transaction.paymentMethod,
      metadata: {
        ...metadata,
        email: metadata?.email || 'user@example.com', // Ensure email is passed for notification service
      }
    });

    console.log(`Payment update event emitted for transaction ${transaction.reference} with status ${status}`);
  }

  /**
   * Send payment notification email via notification service
   */
  private async sendPaymentEmail(transaction: Transaction, status: 'SUCCESS' | 'FAILED' | 'PENDING') {
    try {
      const NOTIFICATION_SERVICE_URL = process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:3005/api/notifications';
      
      // We need the user's email. If it's not in metadata, we might need to fetch from auth service.
      // For now, assume it's in metadata or provide a fallback
      const email = (transaction.metadata as any)?.email || 'user@example.com'; 
      
      let subject = '';
      let message = '';

      switch (status) {
        case 'SUCCESS':
          subject = transaction.type === 'DEBIT' ? 'Wallet Debit Successful' : 'Payment Successful';
          message = transaction.type === 'DEBIT' 
            ? `Your wallet has been debited with ${transaction.currency} ${transaction.amount}. Reference: ${transaction.reference}`
            : `Your payment of ${transaction.currency} ${transaction.amount} was successful. Reference: ${transaction.reference}`;
          break;
        case 'FAILED':
          subject = transaction.type === 'DEBIT' ? 'Wallet Debit Failed' : 'Payment Failed';
          message = transaction.type === 'DEBIT'
            ? `Your wallet debit of ${transaction.currency} ${transaction.amount} failed. Reference: ${transaction.reference}`
            : `Your payment of ${transaction.currency} ${transaction.amount} failed. Reference: ${transaction.reference}`;
          break;
        case 'PENDING':
          subject = transaction.type === 'DEBIT' ? 'Wallet Debit Pending' : 'Payment Pending';
          message = `Your payment/debit of ${transaction.currency} ${transaction.amount} is pending. Reference: ${transaction.reference}`;
          break;
      }

      await axios.post(`${NOTIFICATION_SERVICE_URL}/send`, {
        to: email,
        subject,
        text: message,
      });
      
      console.log(`Email notification sent for transaction ${transaction.reference} with status ${status}`);
    } catch (error: any) {
      console.error(`Failed to send email notification for transaction ${transaction.reference}:`, error.message);
    }
  }

  /**
   * Central logic for handling a successful payment (legacy, for compatibility)
   */
  async handleSuccessfulPayment(transaction: Transaction) {
    await this.processPaymentUpdate(transaction, 'success');
  }

  /**
   * Credit user wallet
   */
  private async creditWallet(userId: string, amount: Decimal) {
    const wallet = await prisma.wallet.findUnique({
      where: { userId },
    });

    if (wallet) {
      await prisma.wallet.update({
        where: { id: wallet.id },
        data: {
          balance: { increment: amount },
        },
      });
    }
  }

  /**
   * Notify Order Service of payment status
   */
  private async notifyOrderService(orderId: string, status: string) {
    try {
      await axios.put(`${ORDER_SERVICE_URL}/${orderId}`, {
        status,
      }, {
        headers: {
          'Content-Type': 'application/json',
          // Internal service secret could go here
        },
      });
      console.log(`Notified Order Service for order ${orderId} with status ${status}`);
    } catch (error: any) {
      console.error(`Failed to notify Order Service for order ${orderId}:`, error.message);
      // In a real app, you might want to queue this for retry
    }
  }

  /**
   * Get all supported payment methods
   */
  async getSupportedMethods() {
    return Object.values(PaymentMethod);
  }
}
