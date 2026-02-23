import { z } from 'zod';

export const initializePaymentSchema = z.object({
  body: z.object({
    amount: z.number().positive(),
    email: z.string().email(),
    paymentMethod: z.enum(['PAYSTACK', 'FLUTTERWAVE', 'INTERSWITCH', 'WALLET', 'BANK_TRANSFER']),
    purpose: z.enum(['TOP_UP', 'ORDER_PAYMENT']),
    orderId: z.string().optional(),
    userId: z.string().optional(), // In case it's not in req.user
    metadata: z.any().optional(),
  }),
});

export const createWalletSchema = z.object({
  body: z.object({
    userId: z.string().uuid(),
    currency: z.string().optional().default('NGN'),
  }),
});

export const creditWalletSchema = z.object({
  body: z.object({
    userId: z.string().uuid(),
    amount: z.number().positive(),
    description: z.string().optional(),
    reference: z.string(),
  }),
});

export const debitWalletSchema = z.object({
  body: z.object({
    userId: z.string().uuid(),
    amount: z.number().positive(),
    description: z.string().optional(),
    reference: z.string(),
  }),
});

export const verifyPaymentSchema = z.object({
  params: z.object({
    reference: z.string(),
  }),
});

export const bankTransferSchema = z.object({
  body: z.object({
    amount: z.number().positive(),
    accountNumber: z.string(),
    accountName: z.string(),
    bankName: z.string(),
    reference: z.string(),
  }),
});
