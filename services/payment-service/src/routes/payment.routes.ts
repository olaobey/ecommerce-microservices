import { Router } from 'express';
import { initializePayment, verifyPayment, initializePaymentSchema } from '../controllers/payment.controller';
import { handleWebhook } from '../controllers/webhook.controller';
import { validate } from '../middleware/validate';

const router = Router();

router.post('/initialize', validate(initializePaymentSchema), initializePayment);
router.get('/verify/:reference', verifyPayment);

// Webhook routes
router.post('/webhooks/:gateway', handleWebhook);

export default router;
