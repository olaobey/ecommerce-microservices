import dotenv from 'dotenv';
dotenv.config();

import app from './app';
import { initializePaymentConsumer } from './consumers/payment.consumer';

const PORT = process.env.PORT || 3005;

const server = app.listen(PORT, async () => {
  console.log(`Email Service running on port ${PORT}`);
  
  // Initialize Kafka Consumers
  try {
    await initializePaymentConsumer();
    console.log('Kafka Consumers initialized');
  } catch (error) {
    console.error('Failed to initialize Kafka Consumers:', error);
  }
});

process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server');
  server.close(() => {
    console.log('HTTP server closed');
  });
});
