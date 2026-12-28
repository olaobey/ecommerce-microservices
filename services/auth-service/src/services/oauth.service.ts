import { User } from '@prisma/client';
import { AppError } from '../utils/errors';
import prisma from '../utils/prisma';
import { cache } from '../utils/redis';

export interface OAuthProfile {
  provider: 'google' | 'facebook';
  providerId: string;
  email?: string;
  /** Whether the provider states that the user owns this address */
  emailVerified: boolean;
  name?: string;
}

/** Finds, links or creates the local account for an external identity. */
export const resolveOAuthUser = async (profile: OAuthProfile): Promise<User> => {
  const identity =
    profile.provider === 'google' ? { googleId: profile.providerId } : { facebookId: profile.providerId };

  const linked = await prisma.user.findFirst({ where: identity });
  if (linked) return linked;

  if (!profile.email) {
    throw new AppError(400, 'The provider did not share an email address', 'OAUTH_EMAIL_REQUIRED');
  }

  const existing = await prisma.user.findUnique({ where: { email: profile.email } });
  if (!existing) {
    return prisma.user.create({
      data: { ...identity, email: profile.email, name: profile.name, isVerified: profile.emailVerified },
    });
  }

  // Linking on an unproven address would let someone take over the existing account.
  if (!profile.emailVerified) {
    throw new AppError(409, 'An account with this email already exists', 'OAUTH_ACCOUNT_EXISTS');
  }

  const user = await prisma.user.update({
    where: { id: existing.id },
    data: {
      ...identity,
      isVerified: true,
      // A password set before the address was verified may belong to someone else
      ...(existing.isVerified ? {} : { password: null, verificationToken: null, verificationTokenExpiry: null }),
    },
  });
  await cache.del(`user:${user.id}`);
  return user;
};
