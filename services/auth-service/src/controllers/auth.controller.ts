import { Request, Response } from 'express';
import { AuthService } from '../services/auth.service';

const authService = new AuthService();

export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await authService.register(req.body);

    res.status(201).json({
      status: 'success',
      data: result,
    });
  } catch (error: any) {
    console.error('Register error:', error);
    if (error.message === 'User already exists') {
      res.status(400).json({ message: error.message });
      return;
    }
    res.status(500).json({ message: 'Server error' });
  }
};

export const verifyEmail = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await authService.verifyEmail(req.body);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  } catch (error: any) {
    console.error('Verify email error:', error);
    const statusCode = error.message.includes('expired') ? 400 : 
                       error.message.includes('Invalid') ? 400 : 500;
    res.status(statusCode).json({ message: error.message });
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await authService.login(req.body);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  } catch (error: any) {
    console.error('Login error:', error);
    if (error.message.includes('verify your email')) {
      res.status(403).json({ message: error.message });
      return;
    }
    if (error.message === 'Invalid credentials') {
      res.status(400).json({ message: error.message });
      return;
    }
    res.status(500).json({ message: 'Server error' });
  }
};

export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await authService.forgotPassword(req.body);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  } catch (error: any) {
    console.error('Forgot password error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await authService.resetPassword(req.body);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  } catch (error: any) {
    console.error('Reset password error:', error);
    const statusCode = error.message.includes('expired') || error.message.includes('Invalid') ? 400 : 500;
    res.status(statusCode).json({ message: error.message });
  }
};

export const getMe = async (req: Request, res: Response): Promise<void> => {
  try {
    // @ts-ignore - set by auth middleware
    const userId = req.user.id;
    const user = await authService.getUserById(userId);

    if (!user) {
      res.status(404).json({ message: 'User not found' });
      return;
    }

    res.status(200).json({ status: 'success', data: { user } });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

export const getAllUsers = async (req: Request, res: Response): Promise<void> => {
  try {
    const { page, limit, role, isVerified } = req.query;
    
    const params = {
      page: page ? parseInt(page as string) : undefined,
      limit: limit ? parseInt(limit as string) : undefined,
      role: role as 'USER' | 'ADMIN' | undefined,
      isVerified: isVerified === 'true' ? true : isVerified === 'false' ? false : undefined,
    };

    const result = await authService.getAllUsers(params);

    res.status(200).json({ status: 'success', data: result });
  } catch (error) {
    console.error('Get all users error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const getUserById = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const user = await authService.getUserById(id);

    if (!user) {
      res.status(404).json({ message: 'User not found' });
      return;
    }

    res.status(200).json({ status: 'success', data: { user } });
  } catch (error) {
    console.error('Get user by ID error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const getMetrics = async (req: Request, res: Response): Promise<void> => {
  try {
    const metrics = await authService.getMetrics();

    res.status(200).json({ status: 'success', data: metrics });
  } catch (error) {
    console.error('Get metrics error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};
