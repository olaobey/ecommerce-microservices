import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { User } from '@prisma/client';
import prisma from '../utils/prisma';
import { RegisterInput, LoginInput, VerifyEmailInput, ForgotPasswordInput, ResetPasswordInput, UserQueryParams } from '../types/auth.types';
import { EmailClient } from './email.client';
import { generateVerificationCode, generateResetToken, hashToken, isTokenExpired, getTokenExpiry } from '../utils/token.utils';
import { cache } from '../utils/redis';

const JWT_SECRET = process.env.JWT_SECRET || 'secret';
const JWT_EXPIRE = process.env.JWT_EXPIRE || '1d';

export class AuthService {
  private emailClient: EmailClient;

  constructor() {
    this.emailClient = new EmailClient();
  }

  async register(data: RegisterInput) {
    const { email, password, name, role } = data;

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new Error('User already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Generate verification code
    const verificationCode = generateVerificationCode();
    const hashedCode = hashToken(verificationCode);

    const user = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        name,
        role: role || 'USER',
        verificationToken: hashedCode,
        verificationTokenExpiry: getTokenExpiry(15), // 15 minutes
      },
    });

    // Send verification email
    await this.emailClient.sendVerificationEmail(email, verificationCode, name);

    return { 
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
      },
      message: 'Registration successful. Please check your email for verification code.',
    };
  }

  async verifyEmail(data: VerifyEmailInput) {
    const { email, code } = data;
    const hashedCode = hashToken(code);

    const user = await prisma.user.findUnique({ where: { email } });
    
    if (!user) {
      throw new Error('User not found');
    }

    if (user.isVerified) {
      throw new Error('Email already verified');
    }

    if (!user.verificationToken || user.verificationToken !== hashedCode) {
      throw new Error('Invalid verification code');
    }

    if (isTokenExpired(user.verificationTokenExpiry)) {
      throw new Error('Verification code has expired');
    }

    // Verify user
    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        verificationToken: null,
        verificationTokenExpiry: null,
      },
    });

    // Invalidate user cache
    await cache.del(`user:${user.id}`);
    await cache.del(`user:email:${user.email}`);

    // Send welcome email
    await this.emailClient.sendWelcomeEmail(email, user.name || undefined);

    const token = this.generateToken(updatedUser);

    return { 
      user: {
        id: updatedUser.id,
        email: updatedUser.email,
        name: updatedUser.name,
        role: updatedUser.role,
        isVerified: updatedUser.isVerified,
      },
      token,
      message: 'Email verified successfully',
    };
  }

  async login(data: LoginInput) {
    const { email, password } = data;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.password === null) {
      throw new Error('Invalid credentials');
    }

    if (!user.isVerified) {
      throw new Error('Please verify your email before logging in');
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      throw new Error('Invalid credentials');
    }

    // Update last login
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date() },
    });

    // Invalidate user cache on login to refresh lastLogin in cache if needed, 
    // or just let it expire. Since it's frequent, maybe don't cache lastLogin specifically if not needed.
    // However, for consistency:
    await cache.del(`user:${user.id}`);
    await cache.del(`user:email:${user.email}`);

    const token = this.generateToken(user);

    return { 
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        isVerified: user.isVerified,
      },
      token,
    };
  }

  async forgotPassword(data: ForgotPasswordInput) {
    const { email } = data;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Don't reveal if user exists
      return { message: 'If the email exists, a password reset link has been sent' };
    }

    // Generate reset code
    const resetCode = generateVerificationCode();
    const hashedCode = hashToken(resetCode);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetPasswordCode: hashedCode,
        resetPasswordExpiry: getTokenExpiry(15), // 15 minutes
      },
    });

    // Send reset email
    await this.emailClient.sendPasswordResetEmail(email, resetCode, user.name || undefined);

    return { message: 'If the email exists, a password reset code has been sent' };
  }

  async resetPassword(data: ResetPasswordInput) {
    const { email, code, newPassword } = data;
    const hashedCode = hashToken(code);

    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
       throw new Error('User not found');
    }

    if (!user.resetPasswordCode || user.resetPasswordCode !== hashedCode) {
      throw new Error('Invalid or expired reset code');
    }

    if (isTokenExpired(user.resetPasswordExpiry)) {
      throw new Error('Reset code has expired');
    }

    // Hash new password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetPasswordCode: null,
        resetPasswordExpiry: null,
      },
    });

    // Invalidate user cache
    await cache.del(`user:${user.id}`);
    await cache.del(`user:email:${user.email}`);

    return { message: 'Password reset successfully' };
  }

  async getUserById(userId: string) {
    const cachedUser = await cache.get(`user:${userId}`);
    if (cachedUser) return cachedUser;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { 
        id: true, 
        email: true, 
        name: true, 
        role: true, 
        isVerified: true,
        lastLogin: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (user) {
      await cache.set(`user:${userId}`, user, 3600);
    }
    return user;
  }

  async getAllUsers(params: UserQueryParams = {}) {
    const { page = 1, limit = 10, role, isVerified } = params;
    const skip = (page - 1) * limit;

    const where: any = {};
    if (role) where.role = role;
    if (isVerified !== undefined) where.isVerified = isVerified;

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isVerified: true,
          lastLogin: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.user.count({ where }),
    ]);

    return {
      users,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getMetrics() {
    const [
      totalUsers,
      verifiedUsers,
      unverifiedUsers,
      adminUsers,
      recentRegistrations,
      recentLogins,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { isVerified: true } }),
      prisma.user.count({ where: { isVerified: false } }),
      prisma.user.count({ where: { role: 'ADMIN' } }),
      prisma.user.count({
        where: {
          createdAt: {
            gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), // Last 7 days
          },
        },
      }),
      prisma.user.count({
        where: {
          lastLogin: {
            gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000), // Last 7 days
          },
        },
      }),
    ]);

    return {
      totalUsers,
      verifiedUsers,
      unverifiedUsers,
      adminUsers,
      regularUsers: totalUsers - adminUsers,
      verificationRate: totalUsers > 0 ? ((verifiedUsers / totalUsers) * 100).toFixed(2) : '0',
      recentRegistrations,
      recentLogins,
    };
  }

  private generateToken(user: User) {
    return jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, {
      expiresIn: JWT_EXPIRE as jwt.SignOptions['expiresIn'],
    });
  }
}
