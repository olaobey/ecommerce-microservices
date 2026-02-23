import app from './app';
import dotenv from 'dotenv';
import { initializePaymentConsumer } from './consumers/payment.consumer';

dotenv.config();

const PORT = process.env.PORT || 3003;

const server = app.listen(PORT, async () => {
  console.log(`Order Service running on port ${PORT}`);
  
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
