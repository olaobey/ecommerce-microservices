import { Router } from 'express';
import * as payments from '../controllers/payment.controller';
import * as wallets from '../controllers/wallet.controller';
import { protect, restrictTo } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate';
import * as schemas from '../schemas/payment.schema';
import { asyncHandler } from '../utils/async-handler';

const router = Router();
const admin = restrictTo('ADMIN');

// Webhooks are mounted in app.ts: they need the raw body and authenticate by signature
router.use(protect);

router.post('/initialize', validate(schemas.initializePaymentSchema), asyncHandler(payments.initializePayment));
router.get('/verify/:reference', validate(schemas.verifyPaymentSchema), asyncHandler(payments.verifyPayment));

router.get('/wallet', asyncHandler(wallets.getWallet));
router.get('/wallet/transactions', validate(schemas.paginationSchema), asyncHandler(wallets.getWalletTransactions));
router.post('/wallet/credit', admin, validate(schemas.walletAdjustmentSchema), asyncHandler(wallets.creditWallet));
router.post('/wallet/debit', admin, validate(schemas.walletAdjustmentSchema), asyncHandler(wallets.debitWallet));

router.get(
  '/bank-transfer/pending',
  admin,
  validate(schemas.paginationSchema),
  asyncHandler(payments.getPendingTransfers),
);
router.post(
  '/bank-transfer/confirm',
  admin,
  validate(schemas.confirmTransferSchema),
  asyncHandler(payments.confirmBankTransfer),
);
router.post(
  '/bank-transfer/reject',
  admin,
  validate(schemas.rejectTransferSchema),
  asyncHandler(payments.rejectBankTransfer),
);

export default router;
