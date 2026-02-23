import axios from 'axios';
import { PaymentMethod, Transaction, TransactionStatus } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import prisma from '../../utils/prisma';
import { PaymentGateway, InitializePaymentResponse, VerifyPaymentResponse } from './types';

const FLUTTERWAVE_SECRET_KEY = process.env.FLUTTERWAVE_SECRET_KEY || '';
const FLUTTERWAVE_BASE_URL = 'https://api.flutterwave.com/v3';

export class FlutterwaveGateway implements PaymentGateway {
  name = PaymentMethod.FLUTTERWAVE;

  async initializePayment(userId: string, amount: number, email: string, metadata?: any): Promise<InitializePaymentResponse> {
    try {
      const reference = `FLW-${Date.now()}-${Math.random().toString(36).substring(7)}`;

      const payload = {
        tx_ref: reference,
        amount,
        currency: metadata?.currency || 'NGN',
        redirect_url: metadata?.redirect_url || `${process.env.FRONTEND_URL || 'http://localhost:3000'}/payment/verify`,
        customer: {
          email,
          name: metadata?.name || email,
        },
        customizations: {
          title: metadata?.title || 'E-commerce Payment',
          description: metadata?.description || 'Payment for order',
          logo: process.env.LOGO_URL || '',
        },
        meta: {
          ...metadata,
          userId,
        },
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
          currency: payload.currency,
          status: 'PENDING',
          paymentMethod: this.name,
          reference,
          externalRef: response.data.data.id?.toString(),
          description: metadata?.description || 'Flutterwave payment',
          metadata: metadata || {},
        },
      });

      return {
        reference,
        authorizationUrl: response.data.data.link,
        externalRef: response.data.data.id?.toString(),
        data: response.data.data,
      };
    } catch (error: any) {
      console.error('Flutterwave initialization error:', error.response?.data || error.message);
      throw new Error('Failed to initialize Flutterwave payment');
    }
  }

  async verifyPayment(reference: string): Promise<VerifyPaymentResponse> {
    try {
      const transaction = await prisma.transaction.findUnique({
        where: { reference },
      });

      if (!transaction) {
        throw new Error('Transaction record not found');
      }

      if (transaction.status === 'COMPLETED') {
        return {
          status: 'success',
          message: 'Payment already verified',
          transaction,
        };
      }

      // Verify with Flutterwave
      // Note: Flutterwave verification usually uses transaction ID or reference
      // If we have externalRef (ID), we use that, otherwise we search by tx_ref
      const verifyUrl = transaction.externalRef 
        ? `${FLUTTERWAVE_BASE_URL}/transactions/${transaction.externalRef}/verify`
        : `${FLUTTERWAVE_BASE_URL}/transactions/verify_by_reference?tx_ref=${reference}`;

      const response = await axios.get(
        verifyUrl,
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

        return {
          status: 'success',
          message: 'Payment verified successfully',
          transaction: updatedTransaction,
          data: paymentData,
        };
      } else {
        await prisma.transaction.update({
          where: { id: transaction.id },
          data: { status: 'FAILED' },
        });

        return {
          status: 'failed',
          message: `Payment status: ${paymentData.status}`,
          data: paymentData,
        };
      }
    } catch (error: any) {
      console.error('Flutterwave verification error:', error.response?.data || error.message);
      throw new Error(error.message || 'Failed to verify Flutterwave payment');
    }
  }

  async handleWebhook(payload: any, signature?: string): Promise<VerifyPaymentResponse> {
    // Flutterwave uses a secret hash set in the dashboard
    const secretHash = process.env.FLUTTERWAVE_WEBHOOK_HASH;
    if (signature && secretHash && signature !== secretHash) {
      throw new Error('Invalid Flutterwave signature');
    }

    const event = payload.event;
    const data = payload.data;
    const reference = data.tx_ref;

    if (data.status === 'successful') {
        const transaction = await prisma.transaction.findUnique({
            where: { reference },
          });
    
          if (!transaction) {
            throw new Error('Transaction not found');
          }
    
          if (transaction.status === 'COMPLETED') {
            return { status: 'success', message: 'Payment already processed', transaction };
          }
    
          const updatedTransaction = await prisma.transaction.update({
            where: { id: transaction.id },
            data: {
              status: 'COMPLETED',
              externalRef: data.id?.toString(),
              metadata: {
                ...(transaction.metadata as object || {}),
                flutterwaveData: data,
              },
            },
          });
    
          return {
            status: 'success',
            message: 'Payment processed via webhook',
            transaction: updatedTransaction,
            data,
          };
    } else if (data.status === 'failed') {
        await prisma.transaction.update({
            where: { reference },
            data: { status: 'FAILED' },
          });
    
          return {
            status: 'failed',
            message: 'Payment failed via webhook',
            data,
          };
    }

    return {
        status: 'pending',
        message: `Status ${data.status} received but not processed`,
        data,
      };
  }
}
