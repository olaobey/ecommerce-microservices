import { Request, Response } from 'express';
import { AuthService } from '../services/auth.service';
import { UserQueryParams } from '../types/auth.types';
import { AppError } from '../utils/errors';

const authService = new AuthService();

const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ status: 'success', data });

export const register = async (req: Request, res: Response) => ok(res, await authService.register(req.body), 201);

export const verifyEmail = async (req: Request, res: Response) => ok(res, await authService.verifyEmail(req.body));

export const resendVerification = async (req: Request, res: Response) =>
  ok(res, await authService.resendVerification(req.body.email));

export const login = async (req: Request, res: Response) => ok(res, await authService.login(req.body));

export const forgotPassword = async (req: Request, res: Response) =>
  ok(res, await authService.forgotPassword(req.body));

export const resetPassword = async (req: Request, res: Response) => ok(res, await authService.resetPassword(req.body));

export const createOAuthCode = (userId: string) => authService.createOAuthCode(userId);

export const exchangeOAuthCode = async (req: Request, res: Response) =>
  ok(res, await authService.exchangeOAuthCode(req.body.code));

const sendUser = async (id: string, res: Response) => {
  const user = await authService.getUserById(id);
  if (!user) throw new AppError(404, 'User not found');
  ok(res, { user });
};

export const getMe = (req: Request, res: Response) => sendUser(req.user!.id, res);

export const getUserById = (req: Request, res: Response) => sendUser(req.params.id, res);

export const getAllUsers = async (req: Request, res: Response) =>
  ok(res, await authService.getAllUsers(req.query as unknown as UserQueryParams));

export const getMetrics = async (_req: Request, res: Response) => ok(res, await authService.getMetrics());
