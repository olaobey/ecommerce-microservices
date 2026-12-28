import app from './app';
import { env } from './config/env';
import { startPaymentConsumer } from './consumers/payment.consumer';
import { OrderService } from './services/order.service';
import { disconnectProducer } from './utils/kafka';
import { logger } from './utils/logger';
import prisma from './utils/prisma';
import redis from './utils/redis';
import { registerShutdown } from './utils/shutdown';

const MAINTENANCE_INTERVAL_MS = 60_000;

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'order-service started'));
const consumer = startPaymentConsumer();

const orderService = new OrderService();
let running = false;
const maintenance = setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await orderService.runMaintenance();
  } catch (err) {
    logger.error({ err }, 'order maintenance failed');
  } finally {
    running = false;
  }
}, MAINTENANCE_INTERVAL_MS);

registerShutdown(server, [
  () => clearInterval(maintenance),
  () => consumer.stop(),
  () => disconnectProducer(),
  () => prisma.$disconnect(),
  () => redis.disconnect(),
]);
