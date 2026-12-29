import { createHash, randomBytes, randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { generateToken } from '../utils/jwt';
import { logger } from '../utils/logger';
import prisma from '../utils/prisma';
import redis from '../utils/redis';

/** Two browser tabs may refresh at the same moment: that is not theft. */
const REUSE_GRACE_MS = 10_000;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const accessTokenLifetime = (token: string): number => {
  const { exp, iat } = jwt.decode(token) as { exp: number; iat: number };
  return exp - iat;
};

/** Short access tokens, renewed with single-use refresh tokens kept in the database. */
export class SessionService {
  async create(user: { id: string; role: string }, familyId: string = randomUUID()) {
    const refreshToken = randomBytes(32).toString('base64url');
    await prisma.$transaction([
      prisma.refreshToken.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } }),
      prisma.refreshToken.create({
        data: {
          userId: user.id,
          familyId,
          tokenHash: hash(refreshToken),
          expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000),
        },
      }),
    ]);
    const token = generateToken(user);
    return { token, refreshToken, expiresIn: accessTokenLifetime(token) };
  }

  async refresh(refreshToken: string) {
    const invalid = new AppError(401, 'Please log in again');
    const tokenHash = hash(refreshToken);

    // Marking it used is conditional, so each token can be exchanged once
    const { count } = await prisma.refreshToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!stored) throw invalid;

    if (count === 0) {
      if (stored.usedAt && Date.now() - stored.usedAt.getTime() < REUSE_GRACE_MS) {
        throw new AppError(409, 'This token was just refreshed', 'REFRESH_IN_PROGRESS');
      }
      if (stored.usedAt) {
        // An old token came back: it was probably stolen, so end that whole login
        logger.warn({ userId: stored.userId }, 'refresh token reused, session ended');
        await prisma.refreshToken.deleteMany({ where: { familyId: stored.familyId } });
      }
      throw invalid;
    }
    return this.create(stored.user, stored.familyId);
  }

  /** Ends one login. Unknown tokens are ignored: the result is the same. */
  async revoke(refreshToken: string) {
    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: hash(refreshToken) } });
    if (stored) await prisma.refreshToken.deleteMany({ where: { familyId: stored.familyId } });
  }

  /** Ends every login, including access tokens that have not expired yet. */
  async revokeAll(userId: string) {
    await prisma.refreshToken.deleteMany({ where: { userId } });
    try {
      const lifetime = accessTokenLifetime(generateToken({ id: userId, role: 'USER' }));
      await redis.set(`auth:revoked:${userId}`, String(Date.now()), 'EX', lifetime + 60);
    } catch (err) {
      logger.error({ err, userId }, 'access tokens could not be revoked, they expire by themselves');
    }
  }
}
