import { Router } from 'express';
import { createOrder, getOrders, deleteOrder, getOrderById, createOrderSchema, updateOrder, updateOrderStatusSchema } from '../controllers/order.controller';
import { validate } from '../middleware/validate';
import { protect } from '../middleware/auth.middleware';

const router = Router();

router.use(protect);

router.post('/', validate(createOrderSchema), createOrder);
router.get('/', getOrders);
router.get('/:id', getOrderById);
router.delete('/:id', deleteOrder);
router.put('/:id/status', validate(updateOrderStatusSchema), updateOrder);

export default router;
