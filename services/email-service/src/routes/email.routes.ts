import { Router } from 'express';
import { sendEmail, sendEmailSchema } from '../controllers/email.controller';
import { validate } from '../middleware/validate';

const router = Router();

router.post('/send', validate(sendEmailSchema), sendEmail);

export default router;
