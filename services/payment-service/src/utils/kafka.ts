import { Consumer, Kafka, Message, Producer } from 'kafkajs';
import client from 'prom-client';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { requestContext } from './context';
import { logger } from './logger';
import { registry } from './metrics';

const SERVICE = 'payment-service';

export const kafka = new Kafka({
  clientId: SERVICE,
  brokers: env.KAFKA_BROKERS.split(','),
  ssl: env.KAFKA_SSL,
  sasl: env.KAFKA_SASL_USERNAME
    ? {
        mechanism: env.KAFKA_SASL_MECHANISM as 'plain',
        username: env.KAFKA_SASL_USERNAME,
        password: env.KAFKA_SASL_PASSWORD ?? '',
      }
    : undefined,
});

const deadLetters = new client.Counter({
  name: 'kafka_dead_letters_total',
  help: 'Messages that could not be processed and were parked',
  labelNames: ['topic'],
  registers: [registry],
});

/** Each service has its own dead-letter topic, because each one fails independently. */
export const deadLetterTopic = (topic: string) => `${topic}.${SERVICE}.dlq`;

let producer: Promise<Producer> | undefined;

/** Shared producer. A failed connection is forgotten so that the next call reconnects. */
const getProducer = (): Promise<Producer> => {
  if (!producer) {
    const instance = kafka.producer();
    producer = instance.connect().then(() => instance);
    producer.catch(() => {
      producer = undefined;
    });
  }
  return producer;
};

/** Publishes messages and throws if Kafka does not acknowledge them. */
export const publish = async (topic: string, messages: Message[]): Promise<void> => {
  await (await getProducer()).send({ topic, messages });
};

/** Throw this for messages that can never succeed: they go straight to the dead-letter topic. */
export class NonRetryableError extends Error {}

type Handler = (payload: unknown, topic: string) => Promise<void>;
type Raw = { key: Buffer | null; value: Buffer | null };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000];

/**
 * Runs the handler with retries. When they are exhausted the message is parked on
 * the dead-letter topic. If that also fails this throws, so the offset is not committed and
 * Kafka redelivers: a message is never silently lost.
 */
export const processMessage = async (
  topic: string,
  message: Raw,
  handler: Handler,
  heartbeat: () => Promise<void> = async () => undefined,
  delays: number[] = RETRY_DELAYS_MS,
): Promise<void> => {
  let lastError: any;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      let payload: any;
      try {
        payload = JSON.parse(message.value?.toString() ?? '');
      } catch {
        throw new NonRetryableError('Message is not valid JSON');
      }
      const requestId = typeof payload?.requestId === 'string' ? payload.requestId : 'event';
      await requestContext.run({ requestId }, () => handler(payload, topic));
      return;
    } catch (err) {
      lastError = err;
      if (err instanceof NonRetryableError || err instanceof ZodError) break;
      logger.warn({ err, topic, attempt }, 'message handling failed');
      for (let waited = 0; waited < (delays[attempt] ?? 0); waited += 2000) {
        await sleep(Math.min(2000, delays[attempt] - waited));
        await heartbeat();
      }
    }
  }
  logger.error({ err: lastError, topic }, 'message moved to dead-letter topic');
  await publish(deadLetterTopic(topic), [
    { key: message.key, value: message.value, headers: { error: String(lastError?.message).slice(0, 500) } },
  ]);
  deadLetters.inc({ topic });
};

/** Starts a consumer in the background and keeps retrying until Kafka is reachable. */
export const startConsumer = (groupId: string, topics: string[], handler: Handler) => {
  let consumer: Consumer | undefined;
  let stopped = false;

  const run = async (): Promise<void> => {
    for (let attempt = 1; !stopped; attempt++) {
      const instance = kafka.consumer({ groupId });
      try {
        await instance.connect();
        await instance.subscribe({ topics, fromBeginning: true });
        instance.on(instance.events.CRASH, ({ payload }) => {
          logger.error({ err: payload.error, groupId }, 'consumer crashed');
          // kafkajs restarts by itself after retriable errors only
          if (!payload.restart && !stopped) setTimeout(run, 5000);
        });
        await instance.run({
          eachMessage: ({ topic, message, heartbeat }) => processMessage(topic, message, handler, heartbeat),
        });
        consumer = instance;
        logger.info({ groupId, topics }, 'consumer started');
        return;
      } catch (err) {
        logger.error({ err, groupId, attempt }, 'consumer failed to start, retrying');
        await instance.disconnect().catch(() => undefined);
        await sleep(Math.min(attempt * 2000, 30_000));
      }
    }
  };
  void run();

  return {
    stop: async () => {
      stopped = true;
      await consumer?.disconnect();
    },
  };
};

export const disconnectProducer = async () => {
  if (producer) await (await producer).disconnect();
};
