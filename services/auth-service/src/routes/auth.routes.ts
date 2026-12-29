import { NextFunction, Request, Response, Router } from 'express';
import { env } from '../config/env';
import passport, { oauthProviders } from '../config/passport';
import * as controller from '../controllers/auth.controller';
import { protect, restrictTo } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate';
import * as schemas from '../schemas/auth.schema';
import { asyncHandler } from '../utils/async-handler';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

const router = Router();

// Public routes
router.post('/register', validate(schemas.registerSchema), asyncHandler(controller.register));
router.post('/verify-email', validate(schemas.verifyEmailSchema), asyncHandler(controller.verifyEmail));
router.post(
  '/resend-verification',
  validate(schemas.resendVerificationSchema),
  asyncHandler(controller.resendVerification),
);
router.post('/login', validate(schemas.loginSchema), asyncHandler(controller.login));
router.post('/forgot-password', validate(schemas.forgotPasswordSchema), asyncHandler(controller.forgotPassword));
router.post('/reset-password', validate(schemas.resetPasswordSchema), asyncHandler(controller.resetPassword));
router.post('/refresh', validate(schemas.refreshTokenSchema), asyncHandler(controller.refresh));
router.post('/logout', validate(schemas.refreshTokenSchema), asyncHandler(controller.logout));

// Protected routes
router.post('/logout-all', protect, asyncHandler(controller.logoutAll));
router.get('/me', protect, asyncHandler(controller.getMe));

// Admin routes
router.get(
  '/users',
  protect,
  restrictTo('ADMIN'),
  validate(schemas.listUsersSchema),
  asyncHandler(controller.getAllUsers),
);
router.get('/users/:id', protect, restrictTo('ADMIN'), asyncHandler(controller.getUserById));
router.get('/metrics', protect, restrictTo('ADMIN'), asyncHandler(controller.getMetrics));

// OAuth: the frontend receives a one-time code and exchanges it for the access token
router.post('/oauth/exchange', validate(schemas.oauthExchangeSchema), asyncHandler(controller.exchangeOAuthCode));

const frontendCallback = (params: Record<string, string>) =>
  `${env.FRONTEND_URL}/auth/callback?${new URLSearchParams(params)}`;

for (const { name, scope } of oauthProviders) {
  router.get(`/${name}`, passport.authenticate(name, { session: false, scope }));
  router.get(`/${name}/callback`, (req: Request, res: Response, next: NextFunction) => {
    passport.authenticate(name, { session: false }, async (err: any, user?: Express.User | false) => {
      try {
        if (err || !user) {
          if (err && !(err instanceof AppError)) logger.error({ err, provider: name }, 'OAuth sign-in failed');
          const error = err instanceof AppError && err.code ? err.code : 'OAUTH_FAILED';
          return res.redirect(frontendCallback({ error }));
        }
        return res.redirect(frontendCallback({ code: await controller.createOAuthCode(user.id) }));
      } catch (error) {
        return next(error);
      }
    })(req, res, next);
  });
}

export default router;
