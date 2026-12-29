import { Router } from 'express';
import { requireInternal } from '../middleware/internal.middleware';
import { validate } from '../middleware/validate';
import { quoteSchema, reserveSchema } from '../schemas/inventory.schema';
import { InventoryService } from '../services/inventory.service';
import { asyncHandler } from '../utils/async-handler';

/** Routes for other services only. */
const router = Router();
const inventory = new InventoryService();

router.use(requireInternal);

router.post(
  '/products/quote',
  validate(quoteSchema),
  asyncHandler(async (req, res) => {
    res.json({ status: 'success', data: { products: await inventory.quote(req.body.productIds) } });
  }),
);

router.post(
  '/reservations',
  validate(reserveSchema),
  asyncHandler(async (req, res) => {
    await inventory.reserve(req.body.orderId, req.body.items);
    res.json({ status: 'success' });
  }),
);

router.post(
  '/reservations/:orderId/release',
  asyncHandler(async (req, res) => {
    await inventory.release(req.params.orderId);
    res.json({ status: 'success' });
  }),
);

export default router;
