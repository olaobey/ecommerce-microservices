import { handlePaymentEvent } from '../consumers/payment.consumer';
import { deadLetterTopic, disconnectProducer, kafka, processMessage } from '../utils/kafka';
import { logger } from '../utils/logger';

/**
 * Processes parked messages once more, after the cause was fixed. Handlers ignore
 * repeats, so this is safe to run at any time. Messages that fail again are parked again.
 * Usage: npm run dlq:replay
 */
const main = async () => {
  const topics = new Map(
    ['payment.success', 'payment.failed', 'payment.refunded'].map((topic) => [deadLetterTopic(topic), topic]),
  );
  const admin = kafka.admin();
  await admin.connect();
  const existing = await admin.listTopics();
  const groupId = 'email-service-dlq-replay';

  for (const [parked, topic] of topics) {
    if (!existing.includes(parked)) continue;

    // Stop at what is parked now, so that messages parked again are not replayed forever
    const latest = await admin.fetchTopicOffsets(parked);
    const [{ partitions: committed }] = await admin.fetchOffsets({ groupId, topics: [parked] });
    const waiting = new Map(
      latest
        .filter(({ partition, high, low }) => {
          const next = Number(committed.find((c) => c.partition === partition)?.offset ?? -1);
          return Number(high) > Math.max(next, Number(low));
        })
        .map(({ partition, high }) => [partition, Number(high)]),
    );
    if (waiting.size === 0) continue;

    const consumer = kafka.consumer({ groupId });
    await consumer.connect();
    await consumer.subscribe({ topic: parked, fromBeginning: true });
    let count = 0;
    await new Promise<void>((resolve, reject) => {
      consumer
        .run({
          eachMessage: async ({ partition, message }) => {
            const end = waiting.get(partition);
            if (end === undefined || Number(message.offset) >= end) return;
            await processMessage(topic, message, handlePaymentEvent, undefined, []);
            count += 1;
            if (Number(message.offset) === end - 1) waiting.delete(partition);
            if (waiting.size === 0) resolve();
          },
        })
        .catch(reject);
    });
    await consumer.disconnect();
    logger.info({ topic: parked, count }, 'dead letters replayed');
  }
  await admin.disconnect();
  await disconnectProducer();
};

main()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.error({ err }, 'replay failed');
    process.exit(1);
  });
