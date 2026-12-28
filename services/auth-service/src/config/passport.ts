import { randomBytes, timingSafeEqual } from 'crypto';
import { Request } from 'express';
import passport from 'passport';
import { Strategy as FacebookStrategy } from 'passport-facebook';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { resolveOAuthUser } from '../services/oauth.service';
import { env } from './env';

const STATE_COOKIE = 'oauth_state';

/** Stores the OAuth `state` in a cookie, which ties the callback to the browser that started it. */
export const cookieStateStore = {
  store(req: Request, callback: (err: Error | null, state?: string) => void) {
    const state = randomBytes(24).toString('base64url');
    req.res!.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.PUBLIC_API_URL.startsWith('https://'),
      maxAge: 10 * 60 * 1000,
      path: '/api/auth',
    });
    callback(null, state);
  },

  verify(req: Request, state: string, callback: (err: Error | null, ok?: boolean, info?: unknown) => void) {
    const cookie = (req.headers.cookie ?? '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${STATE_COOKIE}=`));
    const expected = Buffer.from(cookie?.slice(STATE_COOKIE.length + 1) ?? '');
    const actual = Buffer.from(String(state ?? ''));
    req.res!.clearCookie(STATE_COOKIE, { path: '/api/auth' });
    if (expected.length === 0 || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      return callback(null, false, { message: 'Invalid OAuth state' });
    }
    return callback(null, true);
  },
};

const callbackURL = (provider: string) => `${env.PUBLIC_API_URL}/api/auth/${provider}/callback`;

export const oauthProviders: Array<{ name: 'google' | 'facebook'; scope: string[] }> = [];

if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
  oauthProviders.push({ name: 'google', scope: ['profile', 'email'] });
  passport.use(
    new GoogleStrategy(
      {
        clientID: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        callbackURL: callbackURL('google'),
        store: cookieStateStore as any,
      },
      (_accessToken, _refreshToken, profile, done) => {
        const email = profile.emails?.[0];
        resolveOAuthUser({
          provider: 'google',
          providerId: profile.id,
          email: email?.value,
          emailVerified: String(email?.verified) === 'true',
          name: profile.displayName,
        }).then((user) => done(null, user), done);
      },
    ),
  );
}

if (env.FACEBOOK_APP_ID && env.FACEBOOK_APP_SECRET) {
  oauthProviders.push({ name: 'facebook', scope: ['email'] });
  passport.use(
    new FacebookStrategy(
      {
        clientID: env.FACEBOOK_APP_ID,
        clientSecret: env.FACEBOOK_APP_SECRET,
        callbackURL: callbackURL('facebook'),
        profileFields: ['id', 'displayName', 'email'],
        store: cookieStateStore,
      } as any,
      (_accessToken: string, _refreshToken: string, profile: any, done: (err: any, user?: any) => void) => {
        resolveOAuthUser({
          provider: 'facebook',
          providerId: profile.id,
          email: profile.emails?.[0]?.value,
          // Facebook gives no per-address verification flag
          emailVerified: false,
          name: profile.displayName,
        }).then((user) => done(null, user), done);
      },
    ),
  );
}

export default passport;
