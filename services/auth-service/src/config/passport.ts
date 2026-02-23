import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as FacebookStrategy } from 'passport-facebook';
import prisma from '../utils/prisma';

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'kv';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'kv';
const FACEBOOK_APP_ID = process.env.FACEBOOK_APP_ID || 'kv';
const FACEBOOK_APP_SECRET = process.env.FACEBOOK_APP_SECRET || 'kv';

passport.serializeUser((user: any, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id: string, done) => {
  try {
    const user = await prisma.user.findUnique({ where: { id } });
    done(null, user);
  } catch (error) {
    done(error, null);
  }
});

// Google Strategy
passport.use(
  new GoogleStrategy(
    {
      clientID: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      callbackURL: '/api/auth/google/callback',
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const existingUser = await prisma.user.findUnique({
          where: { googleId: profile.id },
        });

        if (existingUser) {
          return done(null, existingUser);
        }

        // If email exists but not linked to google, we might want to link or error.
        // For simplicity, we assume if email matches, it's the same user or we create new.
        // Here, we just create a new user if not found by Google ID.
        // Ideally check by email too.
        let userByEmail = null;
        if (profile.emails && profile.emails.length > 0) {
           userByEmail = await prisma.user.findUnique({ where: { email: profile.emails[0].value } });
        }

        if (userByEmail) {
           // Link account
           const updatedUser = await prisma.user.update({
               where: { id: userByEmail.id },
               data: { googleId: profile.id }
           });
           return done(null, updatedUser);
        }

        const newUser = await prisma.user.create({
          data: {
            email: profile.emails ? profile.emails[0].value : `google_${profile.id}@example.com`,
            googleId: profile.id,
            name: profile.displayName,
            // Password is optional now
          },
        });
        done(null, newUser);
      } catch (error) {
        done(error as Error, undefined);
      }
    }
  )
);

// Facebook Strategy
passport.use(
  new FacebookStrategy(
    {
      clientID: FACEBOOK_APP_ID,
      clientSecret: FACEBOOK_APP_SECRET,
      callbackURL: '/api/auth/facebook/callback',
      profileFields: ['id', 'displayName', 'photos', 'email'],
    },
    async (accessToken, refreshToken, profile, done) => {
      try {
        const existingUser = await prisma.user.findUnique({
          where: { facebookId: profile.id },
        });

        if (existingUser) {
          return done(null, existingUser);
        }

        let userByEmail = null;
        if (profile.emails && profile.emails.length > 0) {
            userByEmail = await prisma.user.findUnique({ where: { email: profile.emails[0].value } });
        }

        if (userByEmail) {
            const updatedUser = await prisma.user.update({
                where: { id: userByEmail.id },
                data: { facebookId: profile.id }
            });
            return done(null, updatedUser);
        }

        const newUser = await prisma.user.create({
          data: {
            email: profile.emails ? profile.emails[0].value : `facebook_${profile.id}@example.com`,
            facebookId: profile.id,
            name: profile.displayName
          },
        });
        done(null, newUser);
      } catch (error) {
        done(error as Error, undefined);
      }
    }
  )
);

export default passport;
