import { Router } from 'express';
import * as controller from '../controllers/order.controller';
import { protect, restrictTo } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate';
import { createOrderSchema, updateOrderStatusSchema } from '../schemas/order.schema';
import { asyncHandler } from '../utils/async-handler';

const router = Router();

router.use(protect);

// Before /:id, which would otherwise match it
router.get('/payment-issues', restrictTo('ADMIN'), asyncHandler(controller.getPaymentIssues));

router.post('/', validate(createOrderSchema), asyncHandler(controller.createOrder));
router.get('/', asyncHandler(controller.getOrders));
router.get('/:id', asyncHandler(controller.getOrderById));
router.delete('/:id', asyncHandler(controller.cancelOrder));
router.put('/:id/status', restrictTo('ADMIN'), validate(updateOrderStatusSchema), asyncHandler(controller.updateOrder));

export default router;
