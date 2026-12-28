import { z } from 'zod';

export const createOrderSchema = z.object({
  body: z.object({
    items: z
      .array(z.object({ productId: z.string().min(1), quantity: z.number().int().positive().max(10_000) }))
      .min(1, 'Order must contain at least one item')
      .max(100),
  }),
});

export const updateOrderStatusSchema = z.object({
  body: z.object({
    status: z.enum(['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
  }),
});

/** Payload of `payment.success` and `payment.failed`, published by the payment service. */
export const paymentEventSchema = z.object({
  eventId: z.string(),
  reference: z.string(),
  purpose: z.enum(['TOP_UP', 'ORDER_PAYMENT']).nullable(),
  orderId: z.string().nullable(),
  amount: z.string(),
  currency: z.string(),
});
export type PaymentEvent = z.infer<typeof paymentEventSchema>;
