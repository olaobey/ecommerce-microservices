import app from './app';
import { verifyMailer } from './config/email';
import { env } from './config/env';
import { startPaymentConsumer } from './consumers/payment.consumer';
import { disconnectProducer } from './utils/kafka';
import { logger } from './utils/logger';
import redis from './utils/redis';
import { registerShutdown } from './utils/shutdown';

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'email-service started'));
void verifyMailer();
const consumer = startPaymentConsumer();

registerShutdown(server, [() => consumer.stop(), () => disconnectProducer(), () => redis.disconnect()]);
