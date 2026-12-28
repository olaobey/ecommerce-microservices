import { createHash, randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { User } from '@prisma/client';
import prisma from '../utils/prisma';
import {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  UserQueryParams,
  VerifyEmailInput,
} from '../types/auth.types';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import redis, { cache } from '../utils/redis';
import {
  CODE_TTL_MINUTES,
  codeExpiry,
  codeMatches,
  generateCode,
  hashCode,
  MAX_CODE_ATTEMPTS,
} from '../utils/token.utils';
import { EmailClient } from './email.client';
import { SessionService } from './session.service';

const BCRYPT_ROUNDS = 12;
const RESEND_COOLDOWN_MS = 60 * 1000;
const OAUTH_CODE_TTL_SECONDS = 60;

const publicUser = (user: User) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
  isVerified: user.isVerified,
});

/** Runs work after the response so that its duration or failure reveals nothing to the caller. */
const inBackground = (description: string, work: Promise<unknown>) => {
  work.catch((err) => logger.error({ err }, `${description} failed`));
};

const oauthKey = (code: string) => `oauth:code:${createHash('sha256').update(code).digest('hex')}`;

/** True if a code was issued less than a minute ago. */
const issuedRecently = (expiry: Date | null) =>
  expiry !== null && expiry.getTime() - CODE_TTL_MINUTES * 60 * 1000 > Date.now() - RESEND_COOLDOWN_MS;

export class AuthService {
  private emailClient = new EmailClient();
  private sessions = new SessionService();
  private dummyHash = bcrypt.hash(randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

  async register(data: RegisterInput) {
    const { email, password, name } = data;
    if (await prisma.user.findUnique({ where: { email } })) {
      throw new AppError(409, 'User already exists');
    }

    const code = generateCode();
    const user = await prisma.user.create({
      data: {
        email,
        name,
        password: await bcrypt.hash(password, BCRYPT_ROUNDS),
        verificationToken: hashCode(code),
        verificationTokenExpiry: codeExpiry(),
      },
    });

    // The account exists even if the email fails: the user can ask for another code.
    inBackground('verification email', this.emailClient.sendVerificationEmail(email, code, name));

    return {
      user: publicUser(user),
      message: 'Registration successful. Please check your email for verification code.',
    };
  }

  async resendVerification(email: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (user && !user.isVerified && user.password && !issuedRecently(user.verificationTokenExpiry)) {
      const code = generateCode();
      await prisma.user.update({
        where: { id: user.id },
        data: { verificationToken: hashCode(code), verificationTokenExpiry: codeExpiry(), verificationAttempts: 0 },
      });
      inBackground('verification email', this.emailClient.sendVerificationEmail(email, code, user.name));
    }
    return { message: 'If the account exists and is not verified, a new code has been sent' };
  }

  async verifyEmail({ email, code }: VerifyEmailInput) {
    const invalid = new AppError(400, 'Invalid or expired verification code');

    // Counting the attempt before comparing keeps parallel guesses within the limit.
    const { count } = await prisma.user.updateMany({
      where: {
        email,
        isVerified: false,
        verificationToken: { not: null },
        verificationTokenExpiry: { gt: new Date() },
        verificationAttempts: { lt: MAX_CODE_ATTEMPTS },
      },
      data: { verificationAttempts: { increment: 1 } },
    });
    if (count === 0) throw invalid;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user?.verificationToken || !codeMatches(code, user.verificationToken)) throw invalid;

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: { isVerified: true, verificationToken: null, verificationTokenExpiry: null, verificationAttempts: 0 },
    });
    await cache.del(`user:${user.id}`);
    inBackground('welcome email', this.emailClient.sendWelcomeEmail(email, user.name));

    return {
      user: publicUser(updatedUser),
      ...(await this.sessions.create(updatedUser)),
      message: 'Email verified successfully',
    };
  }

  async login({ email, password }: LoginInput) {
    const user = await prisma.user.findUnique({ where: { email } });

    // Always compare, so that response time does not reveal whether the account exists
    const isMatch = await bcrypt.compare(password, user?.password ?? (await this.dummyHash));
    if (!user?.password || !isMatch) {
      throw new AppError(401, 'Invalid credentials');
    }
    if (!user.isVerified) {
      throw new AppError(403, 'Please verify your email before logging in', 'EMAIL_NOT_VERIFIED');
    }

    await prisma.user.update({ where: { id: user.id }, data: { lastLogin: new Date() } });
    await cache.del(`user:${user.id}`);

    return { user: publicUser(user), ...(await this.sessions.create(user)) };
  }

  async forgotPassword({ email }: ForgotPasswordInput) {
    inBackground('password reset request', this.issueResetCode(email));
    return { message: 'If the email exists, a password reset code has been sent' };
  }

  private async issueResetCode(email: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || issuedRecently(user.resetPasswordExpiry)) return;

    const code = generateCode();
    await prisma.user.update({
      where: { id: user.id },
      data: { resetPasswordCode: hashCode(code), resetPasswordExpiry: codeExpiry(), resetPasswordAttempts: 0 },
    });
    await this.emailClient.sendPasswordResetEmail(email, code, user.name);
  }

  async resetPassword({ email, code, newPassword }: ResetPasswordInput) {
    const invalid = new AppError(400, 'Invalid or expired reset code');

    const { count } = await prisma.user.updateMany({
      where: {
        email,
        resetPasswordCode: { not: null },
        resetPasswordExpiry: { gt: new Date() },
        resetPasswordAttempts: { lt: MAX_CODE_ATTEMPTS },
      },
      data: { resetPasswordAttempts: { increment: 1 } },
    });
    if (count === 0) throw invalid;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user?.resetPasswordCode || !codeMatches(code, user.resetPasswordCode)) throw invalid;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: await bcrypt.hash(newPassword, BCRYPT_ROUNDS),
        // Receiving the code proves ownership of the address
        isVerified: true,
        resetPasswordCode: null,
        resetPasswordExpiry: null,
        resetPasswordAttempts: 0,
      },
    });
    await cache.del(`user:${user.id}`);
    // Whoever knew the old password must not stay logged in
    await this.sessions.revokeAll(user.id);

    return { message: 'Password reset successfully' };
  }

  /** Issues a short-lived, single-use code so that the access token never appears in a URL. */
  async createOAuthCode(userId: string): Promise<string> {
    const code = randomBytes(32).toString('base64url');
    await redis.set(oauthKey(code), userId, 'EX', OAUTH_CODE_TTL_SECONDS);
    return code;
  }

  async exchangeOAuthCode(code: string) {
    const userId = await redis.getdel(oauthKey(code));
    const user = userId && (await prisma.user.findUnique({ where: { id: userId } }));
    if (!user) throw new AppError(400, 'Invalid or expired code');
    return { user: publicUser(user), ...(await this.sessions.create(user)) };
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

  async getAllUsers(params: UserQueryParams) {
    const { page, limit, role, isVerified } = params;
    const skip = (page - 1) * limit;

    const where = { role, isVerified };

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
    const [totalUsers, verifiedUsers, unverifiedUsers, adminUsers, recentRegistrations, recentLogins] =
      await Promise.all([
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
}
