import { z } from 'zod';

export const quoteSchema = z.object({
  body: z.object({ productIds: z.array(z.string().min(1)).min(1).max(100) }),
});

export const reserveSchema = z.object({
  body: z.object({
    orderId: z.string().uuid(),
    items: z
      .array(z.object({ productId: z.string().min(1), quantity: z.number().int().positive() }))
      .min(1)
      .max(100),
  }),
});
