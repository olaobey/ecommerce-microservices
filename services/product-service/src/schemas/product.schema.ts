import { z } from 'zod';

export const createProductSchema = z.object({
  body: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    price: z.coerce.number().positive(),
    stock: z.coerce.number().int().nonnegative(),
    categoryId: z.string().min(1),
    isActive: z.preprocess((val) => val === 'true' || val === true, z.boolean()).default(true),
  }),
});

export const updateProductSchema = z.object({
  body: z.object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    price: z.coerce.number().positive().optional(),
    stock: z.coerce.number().int().nonnegative().optional(),
    categoryId: z.string().min(1).optional(),
    isActive: z.preprocess((val) => val === 'true' || val === true, z.boolean()).optional(),
    images: z.preprocess((val) => {
      if (!val) return undefined;
      return Array.isArray(val) ? val : [val];
    }, z.array(z.string())).optional(),
  }),
});
