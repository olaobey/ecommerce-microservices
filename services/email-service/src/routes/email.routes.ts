import { Router } from 'express';
import { sendEmail } from '../controllers/email.controller';
import { requireInternal } from '../middleware/internal.middleware';
import { validate } from '../middleware/validate';
import { sendEmailSchema } from '../schemas/email.schema';
import { asyncHandler } from '../utils/async-handler';

/** For other services only: a public version of this route would be an open mail relay. */
const router = Router();

router.post('/send', requireInternal, validate(sendEmailSchema), asyncHandler(sendEmail));

export default router;
