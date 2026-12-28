import bcrypt from 'bcryptjs';
import { registerSchema } from '../schemas/auth.schema';
import prisma from '../utils/prisma';

/**
 * Creates an administrator, or promotes an existing user.
 * Usage: ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin
 */
const main = async () => {
  const { email, password } = registerSchema.shape.body.parse({
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });
  const hash = await bcrypt.hash(password, 12);
  const { id } = await prisma.user.upsert({
    where: { email },
    create: { email, password: hash, role: 'ADMIN', isVerified: true },
    update: { password: hash, role: 'ADMIN', isVerified: true },
  });
  await prisma.refreshToken.deleteMany({ where: { userId: id } });
  console.log(`Administrator ready: ${email}`);
};

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
