import prisma from '../utils/prisma';
import { publish } from '../utils/kafka';
import { logger } from '../utils/logger';

const BATCH_SIZE = 50;
const POLL_INTERVAL_MS = 1000;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Sends waiting events in order and returns how many were sent. If Kafka is down the
 * transaction rolls back and they stay in the outbox. An event can be sent twice after a
 * crash, so consumers must tolerate repeats.
 */
export const publishPending = (): Promise<number> =>
  prisma.$transaction(
    async (tx) => {
      // SKIP LOCKED lets several replicas run this at once
      const events = await tx.$queryRaw<Array<{ id: string; topic: string; key: string; payload: unknown }>>`
        SELECT "id", "topic", "key", "payload" FROM "outbox_events"
        WHERE "publishedAt" IS NULL ORDER BY "createdAt" LIMIT ${BATCH_SIZE} FOR UPDATE SKIP LOCKED`;
      for (const event of events) {
        await publish(event.topic, [{ key: event.key, value: JSON.stringify(event.payload) }]);
        await tx.outboxEvent.update({ where: { id: event.id }, data: { publishedAt: new Date() } });
      }
      return events.length;
    },
    { timeout: 60_000 },
  );

export const startOutboxPublisher = () => {
  let stopped = false;
  let timer: NodeJS.Timeout;
  let lastCleanup = 0;

  const tick = async () => {
    let delay = POLL_INTERVAL_MS;
    try {
      if ((await publishPending()) === BATCH_SIZE) delay = 0;
      if (Date.now() - lastCleanup > 60 * 60 * 1000) {
        lastCleanup = Date.now();
        await prisma.outboxEvent.deleteMany({ where: { publishedAt: { lt: new Date(Date.now() - RETENTION_MS) } } });
      }
    } catch (err) {
      logger.error({ err }, 'outbox publishing failed, will retry');
      delay = 5000;
    }
    if (!stopped) timer = setTimeout(tick, delay);
  };
  timer = setTimeout(tick, 0);

  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
};
