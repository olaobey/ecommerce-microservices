import axios from 'axios';
import prisma from '../utils/prisma';
import { Decimal } from '@prisma/client/runtime/library';

const FLUTTERWAVE_SECRET_KEY = process.env.FLUTTERWAVE_SECRET_KEY || '';
const FLUTTERWAVE_BASE_URL = 'https://api.flutterwave.com/v3';

export class FlutterwaveService {
  /**
   * Initialize Flutterwave payment
   */
  async initializePayment(userId: string, amount: number, email: string, metadata?: any) {
    try {
      const reference = `FLW-${Date.now()}-${Math.random().toString(36).substring(7)}`;

      const payload = {
        tx_ref: reference,
        amount,
        currency: 'NGN',
        redirect_url: `${process.env.FRONTEND_URL || 'http://localhost:3000'}/payment/verify`,
        customer: {
          email,
          name: metadata?.name || email,
        },
        customizations: {
          title: 'E-commerce Payment',
          description: metadata?.description || 'Payment for order',
          logo: process.env.LOGO_URL || '',
        },
        meta: metadata,
      };

      const response = await axios.post(
        `${FLUTTERWAVE_BASE_URL}/payments`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${FLUTTERWAVE_SECRET_KEY}`,
            'Content-Type': 'application/json',
          },
        }
      );

      // Create pending transaction
      await prisma.transaction.create({
        data: {
          userId,
          type: 'CREDIT',
          amount: new Decimal(amount),
          currency: 'NGN',
          status: 'PENDING',
          paymentMethod: 'FLUTTERWAVE',
          reference,
          externalRef: response.data.data.id?.toString(),
          description: 'Flutterwave payment',
          metadata: metadata || {},
        },
      });

      return {
        reference,
        authorizationUrl: response.data.data.link,
        externalRef: response.data.data.id,
      };
    } catch (error: any) {
      console.error('Flutterwave initialization error:', error.response?.data || error.message);
      throw new Error('Failed to initialize Flutterwave payment');
    }
  }

  /**
   * Verify Flutterwave payment
   */
  async verifyPayment(reference: string) {
    try {
      const transaction = await prisma.transaction.findUnique({
        where: { reference },
      });

      if (!transaction) {
        throw new Error('Transaction not found');
      }

      if (transaction.status === 'COMPLETED') {
        return {
          status: 'success',
          message: 'Payment already verified',
          transaction,
        };
      }

      // Verify with Flutterwave
      const response = await axios.get(
        `${FLUTTERWAVE_BASE_URL}/transactions/${transaction.externalRef}/verify`,
        {
          headers: {
            Authorization: `Bearer ${FLUTTERWAVE_SECRET_KEY}`,
          },
        }
      );

      const paymentData = response.data.data;

      if (paymentData.status === 'successful' && paymentData.amount >= transaction.amount.toNumber()) {
        // Update transaction status
        const updatedTransaction = await prisma.transaction.update({
          where: { id: transaction.id },
          data: {
            status: 'COMPLETED',
            metadata: {
              ...(transaction.metadata as object || {}),
              flutterwaveData: paymentData,
            },
          },
        });

        // Credit user's wallet if they have one
        const wallet = await prisma.wallet.findUnique({
          where: { userId: transaction.userId },
        });

        if (wallet) {
          await prisma.wallet.update({
            where: { id: wallet.id },
            data: {
              balance: {
                increment: transaction.amount,
              },
            },
          });
        }

        // Send success email
        const { PaymentService } = require('./payment.service');
        const paymentService = new PaymentService();
        await paymentService.processPaymentUpdate(updatedTransaction, 'success');

        return {
          status: 'success',
          message: 'Payment verified successfully',
          transaction: updatedTransaction,
        };
      } else {
        // Update transaction as failed
        const updatedTransaction = await prisma.transaction.update({
          where: { id: transaction.id },
          data: { status: 'FAILED' },
        });

        // Send failed email
        const { PaymentService } = require('./payment.service');
        const paymentService = new PaymentService();
        await paymentService.processPaymentUpdate(updatedTransaction, 'failed');

        throw new Error('Payment verification failed');
      }
    } catch (error: any) {
      console.error('Flutterwave verification error:', error.response?.data || error.message);
      throw new Error(error.message || 'Failed to verify payment');
    }
  }
}
