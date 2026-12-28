import app from './app';
import { env } from './config/env';
import { logger } from './utils/logger';
import prisma from './utils/prisma';
import redis from './utils/redis';
import { registerShutdown } from './utils/shutdown';

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'product-service started'));

registerShutdown(server, [() => prisma.$disconnect(), () => redis.disconnect()]);
