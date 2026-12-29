import { z } from 'zod';

// Matches DECIMAL(10,2). The tolerance allows for binary fractions such as 19.99.
const price = z.coerce
  .number()
  .positive()
  .max(99_999_999.99)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-4, 'must have at most 2 decimal places');

export const createProductSchema = z.object({
  body: z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    price,
    stock: z.coerce.number().int().nonnegative(),
    categoryId: z.string().min(1),
    isActive: z.preprocess((val) => val === 'true' || val === true, z.boolean()).default(true),
  }),
});

export const updateProductSchema = z.object({
  body: z.object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    price: price.optional(),
    stock: z.coerce.number().int().nonnegative().optional(),
    categoryId: z.string().min(1).optional(),
    isActive: z.preprocess((val) => val === 'true' || val === true, z.boolean()).optional(),
    images: z
      .preprocess((val) => {
        if (!val) return undefined;
        return Array.isArray(val) ? val : [val];
      }, z.array(z.string()))
      .optional(),
  }),
});

export const listProductsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    categoryId: z.string().min(1).optional(),
    search: z.string().trim().min(1).max(100).optional(),
    /** Administrators only */
    includeInactive: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  }),
});
export type ListProductsQuery = z.infer<typeof listProductsSchema>['query'];
