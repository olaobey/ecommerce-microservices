import app from './app';
import { env } from './config/env';
import { startOutboxPublisher } from './services/outbox.publisher';
import { RefundService } from './services/refund.service';
import { disconnectProducer } from './utils/kafka';
import { logger } from './utils/logger';
import { observedGauge } from './utils/metrics';
import prisma from './utils/prisma';
import redis from './utils/redis';
import { registerShutdown } from './utils/shutdown';

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'payment-service started'));
const outbox = startOutboxPublisher();

const REFUND_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const refunds = new RefundService();
let checking = false;
const refundCheck = setInterval(async () => {
  if (checking) return;
  checking = true;
  await refunds.syncPending().catch((err) => logger.error({ err }, 'refund check failed'));
  checking = false;
}, REFUND_CHECK_INTERVAL_MS);

observedGauge('payment_outbox_pending', 'Events waiting to be sent to Kafka', () =>
  prisma.outboxEvent.count({ where: { publishedAt: null } }),
);
observedGauge('payment_review_pending', 'Payments received with the wrong amount or currency', () =>
  prisma.transaction.count({ where: { status: 'PROCESSING' } }),
);
observedGauge('payment_refunds_stuck', 'Refunds that have been processing for more than 3 days', () =>
  prisma.refund.count({
    where: { status: 'PROCESSING', createdAt: { lt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) } },
  }),
);

registerShutdown(server, [
  () => outbox.stop(),
  () => clearInterval(refundCheck),
  () => disconnectProducer(),
  () => prisma.$disconnect(),
  () => redis.disconnect(),
]);
