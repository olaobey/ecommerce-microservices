import axios from 'axios';
import { PaymentMethod, Transaction, TransactionStatus } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import prisma from '../../utils/prisma';
import { PaymentGateway, InitializePaymentResponse, VerifyPaymentResponse } from './types';
import crypto from 'crypto';

const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const PAYSTACK_BASE_URL = 'https://api.paystack.co';

export class PaystackGateway implements PaymentGateway {
  name = PaymentMethod.PAYSTACK;

  async initializePayment(userId: string, amount: number, email: string, metadata?: any): Promise<InitializePaymentResponse> {
    try {
      const response = await axios.post(
        `${PAYSTACK_BASE_URL}/transaction/initialize`,
        {
          email,
          amount: amount * 100, // Convert to kobo
          metadata: {
            ...metadata,
            userId,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
            'Content-Type': 'application/json',
          },
        }
      );

      const { reference, authorization_url } = response.data.data;

      // Create pending transaction record
      await prisma.transaction.create({
        data: {
          userId,
          type: 'CREDIT',
          amount: new Decimal(amount),
          currency: 'NGN',
          status: 'PENDING',
          paymentMethod: this.name,
          reference,
          description: metadata?.description || 'Paystack payment',
          metadata: metadata || {},
        },
      });

      return {
        reference,
        authorizationUrl: authorization_url,
        data: response.data.data
      };
    } catch (error: any) {
      console.error('Paystack initialization error:', error.response?.data || error.message);
      throw new Error('Failed to initialize Paystack payment');
    }
  }

  async verifyPayment(reference: string): Promise<VerifyPaymentResponse> {
    try {
      const response = await axios.get(
        `${PAYSTACK_BASE_URL}/transaction/verify/${reference}`,
        {
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
          },
        }
      );

      const paystackData = response.data.data;
      
      const transaction = await prisma.transaction.findUnique({
        where: { reference },
      });

      if (!transaction) {
        throw new Error('Transaction record not found');
      }

      if (paystackData.status === 'success') {
        // Update transaction status
        const updatedTransaction = await prisma.transaction.update({
          where: { reference },
          data: {
            status: 'COMPLETED',
            externalRef: paystackData.id.toString(),
            metadata: {
              ...(transaction.metadata as object || {}),
              paystackData,
            },
          },
        });

        return {
          status: 'success',
          message: 'Payment verified successfully',
          transaction: updatedTransaction,
          data: paystackData
        };
      } else {
        await prisma.transaction.update({
          where: { reference },
          data: { status: 'FAILED' },
        });

        return {
          status: 'failed',
          message: `Payment status: ${paystackData.status}`,
          data: paystackData
        };
      }
    } catch (error: any) {
      console.error('Paystack verification error:', error.response?.data || error.message);
      throw new Error('Failed to verify Paystack payment');
    }
  }

  async handleWebhook(payload: any, signature?: string): Promise<VerifyPaymentResponse> {
    // Verify signature
    if (signature) {
      const hash = crypto
        .createHmac('sha512', PAYSTACK_SECRET_KEY)
        .update(JSON.stringify(payload))
        .digest('hex');
      
      if (hash !== signature) {
        throw new Error('Invalid Paystack signature');
      }
    }

    const event = payload.event;
    const data = payload.data;
    const reference = data.reference;

    if (event === 'charge.success') {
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
        where: { reference },
        data: {
          status: 'COMPLETED',
          externalRef: data.id.toString(),
          metadata: {
            ...(transaction.metadata as object || {}),
            paystackData: data,
          },
        },
      });

      return {
        status: 'success',
        message: 'Payment processed via webhook',
        transaction: updatedTransaction,
        data,
      };
    } else if (event === 'charge.failed') {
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
      message: `Event ${event} received but not processed`,
      data,
    };
  }
}
