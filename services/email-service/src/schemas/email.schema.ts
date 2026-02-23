import { z } from 'zod';

export const sendEmailSchema = z.object({
  body: z.object({
    to: z.string().email(),
    subject: z.string(),
    text: z.string(),
  }),
});
