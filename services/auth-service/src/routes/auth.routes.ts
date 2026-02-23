import passport from 'passport';
import '../config/passport'; // ensure passport config is loaded
import * as jwt from 'jsonwebtoken';
import { Router, Request, Response } from 'express';
import { validate } from '../middleware/validate';
import { protect } from '../middleware/auth';
import { requireAdmin } from '../middleware/admin.middleware';
import { 
  register, 
  login, 
  getMe, 
  verifyEmail, 
  forgotPassword, 
  resetPassword,
  getAllUsers,
  getUserById,
  getMetrics
} from '../controllers/auth.controller';
import { 
  registerSchema, 
  loginSchema, 
  verifyEmailSchema, 
  forgotPasswordSchema, 
  resetPasswordSchema 
} from '../schemas/auth.schema';


const router = Router();
const JWT_SECRET = process.env.JWT_SECRET as string;
const JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';

export const generateToken = (user: { id: string; role: string }) => {
  return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, {
    expiresIn: JWT_EXPIRE as any,
  });
};

// Public routes
router.post('/register', validate(registerSchema), register);
router.post('/verify-email', validate(verifyEmailSchema), verifyEmail);
router.post('/login', validate(loginSchema), login);
router.post('/forgot-password', validate(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', validate(resetPasswordSchema), resetPassword);

// Protected routes
router.get('/me', protect, getMe);

// Admin routes
router.get('/users', protect, requireAdmin, getAllUsers);
router.get('/users/:id', protect, requireAdmin, getUserById);
router.get('/metrics', protect, requireAdmin, getMetrics);

// Google OAuth
router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));
router.get(
  '/google/callback',
  passport.authenticate('google', { session: false, failureRedirect: '/login' }),
  (req: Request, res: Response) => {
    // @ts-ignore
    const token = generateToken(req.user);
    res.redirect(`http://localhost:3000?token=${token}`); // Redirect to frontend with token
  }
);

// Facebook OAuth
router.get('/facebook', passport.authenticate('facebook', { scope: ['email'] }));
router.get(
  '/facebook/callback',
  passport.authenticate('facebook', { session: false, failureRedirect: '/login' }),
  (req: Request, res: Response) => {
    // @ts-ignore
    const token = generateToken(req.user);
    res.redirect(`http://localhost:3000?token=${token}`);
  }
);

export default router;
