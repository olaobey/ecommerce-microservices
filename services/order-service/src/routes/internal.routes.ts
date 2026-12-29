import { Router } from 'express';
import { getPaymentDetails } from '../controllers/order.controller';
import { requireInternal } from '../middleware/internal.middleware';
import { asyncHandler } from '../utils/async-handler';

/** Routes for other services only. */
const router = Router();

router.use(requireInternal);
router.get('/orders/:id', asyncHandler(getPaymentDetails));

export default router;
