import { z } from 'zod';

// Matches DECIMAL(10,2). The tolerance allows for binary fractions such as 19.99.
const amount = z
  .number()
  .positive()
  .max(99_999_999.99)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-4, 'must have at most 2 decimal places');

const reference = z.string().regex(/^[\w.=-]{1,100}$/);

export const initializePaymentSchema = z.object({
  body: z
    .object({
      email: z.string().email(),
      paymentMethod: z.enum(['PAYSTACK', 'FLUTTERWAVE', 'INTERSWITCH', 'WALLET', 'BANK_TRANSFER']),
      purpose: z.enum(['TOP_UP', 'ORDER_PAYMENT']),
      /** Required for top-ups. For orders the order total is charged; a different amount is rejected. */
      amount: amount.optional(),
      orderId: z.string().uuid().optional(),
      metadata: z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional(),
    })
    .superRefine((body, ctx) => {
      const problem = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
      if (body.purpose === 'TOP_UP') {
        if (body.amount === undefined) problem('amount', 'is required for a top-up');
        if (body.paymentMethod === 'WALLET') problem('paymentMethod', 'a wallet cannot top itself up');
        if (body.orderId) problem('orderId', 'is not allowed for a top-up');
      } else if (!body.orderId) {
        problem('orderId', 'is required for an order payment');
      }
    }),
});
export type InitializePaymentInput = z.infer<typeof initializePaymentSchema>['body'];

export const verifyPaymentSchema = z.object({ params: z.object({ reference }) });

/** Manual wallet adjustment by an administrator. */
export const walletAdjustmentSchema = z.object({
  body: z.object({
    userId: z.string().uuid(),
    amount,
    description: z.string().max(200).optional(),
    reference,
  }),
});
export type WalletAdjustmentInput = z.infer<typeof walletAdjustmentSchema>['body'];

export const confirmTransferSchema = z.object({ body: z.object({ reference }) });

export const rejectTransferSchema = z.object({
  body: z.object({ reference, reason: z.string().max(500).optional() }),
});

export const paginationSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
});

export const createRefundSchema = z.object({
  body: z.object({
    /** Reference of the payment to refund */
    reference,
    /** Defaults to the original payment method, or the wallet where that is not possible */
    destination: z.enum(['ORIGINAL', 'WALLET']).optional(),
    reason: z.string().max(200).optional(),
  }),
});
export type CreateRefundInput = z.infer<typeof createRefundSchema>['body'];

export const listRefundsSchema = z.object({
  query: paginationSchema.shape.query.extend({
    status: z.enum(['PROCESSING', 'COMPLETED', 'FAILED']).optional(),
  }),
});
export type ListRefundsQuery = z.infer<typeof listRefundsSchema>['query'];

/** For a refund whose outcome only the provider's dashboard shows. */
export const resolveRefundSchema = z.object({
  body: z.object({ outcome: z.enum(['COMPLETED', 'FAILED']) }),
});
