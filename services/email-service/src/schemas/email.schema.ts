import { z } from 'zod';

export const sendEmailSchema = z.object({
  body: z.object({
    to: z.string().email(),
    subject: z.string().min(1).max(200),
    text: z.string().min(1).max(10_000),
  }),
});

export const paymentEventSchema = z.object({
  eventId: z.string(),
  reference: z.string(),
  type: z.string(),
  amount: z.string(),
  currency: z.string(),
  email: z.string().email().nullable(),
  /** Only on refunds */
  destination: z.enum(['ORIGINAL', 'WALLET']).optional(),
});
