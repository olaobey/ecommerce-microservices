import { Kafka, Producer, Consumer, EachMessageHandler } from 'kafkajs';

const brokers = process.env.KAFKA_BROKERS ? process.env.KAFKA_BROKERS.split(',') : ['localhost:9092'];

const kafka = new Kafka({
  clientId: 'product-service',
  brokers: brokers,
});

let producer: Producer;

/**
 * Get or create Kafka producer
 */
export const getProducer = async (): Promise<Producer> => {
  if (!producer) {
    producer = kafka.producer();
    await producer.connect();
    console.log('Kafka Producer connected');
  }
  return producer;
};

/**
 * Emit a Kafka event
 */
export const emitEvent = async (topic: string, data: any) => {
  try {
    const p = await getProducer();
    await p.send({
      topic,
      messages: [{ value: JSON.stringify(data) }],
    });
    console.log(`Event emitted to topic ${topic}`);
  } catch (error) {
    console.error(`Failed to emit event to topic ${topic}:`, error);
  }
};

/**
 * Start a Kafka consumer
 */
export const startConsumer = async (groupId: string, topics: string[], onMessage: EachMessageHandler) => {
  const consumer: Consumer = kafka.consumer({ groupId });
  await consumer.connect();
  
  for (const topic of topics) {
    await consumer.subscribe({ topic, fromBeginning: true });
  }

  await consumer.run({
    eachMessage: onMessage,
  });

  console.log(`Kafka Consumer started for group ${groupId} on topics: ${topics.join(', ')}`);
  return consumer;
};

export default kafka;
