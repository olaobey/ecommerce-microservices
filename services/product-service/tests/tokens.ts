import jwt from 'jsonwebtoken';

export const bearer = (id: string, role: 'USER' | 'ADMIN' = 'USER', secret = process.env.JWT_SECRET!) => ({
  Authorization: `Bearer ${jwt.sign({ id, role }, secret)}`,
});
export const internal = { 'x-internal-token': process.env.INTERNAL_SERVICE_TOKEN! };
