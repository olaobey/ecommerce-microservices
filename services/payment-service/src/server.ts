import app from './app';
import { env } from './config/env';
import { startOutboxPublisher } from './services/outbox.publisher';
import { disconnectProducer } from './utils/kafka';
import { logger } from './utils/logger';
import prisma from './utils/prisma';
import { registerShutdown } from './utils/shutdown';

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'payment-service started'));
const outbox = startOutboxPublisher();

registerShutdown(server, [() => outbox.stop(), () => disconnectProducer(), () => prisma.$disconnect()]);
