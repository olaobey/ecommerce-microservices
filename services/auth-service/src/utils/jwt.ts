import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export const generateToken = (user: { id: string; role: string }): string =>
  jwt.sign({ id: user.id, role: user.role, iatMs: Date.now() }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRE as jwt.SignOptions['expiresIn'],
  });
