import { EachMessageHandler } from 'kafkajs';
import { startConsumer } from '../utils/kafka';
import { OrderService } from '../services/order.service';
import { OrderStatus } from '@prisma/client';

const orderService = new OrderService();

export const initializePaymentConsumer = async () => {
  const topics = ['payment.success', 'payment.failed'];
  const groupId = 'order-service-group';

  const onMessage: EachMessageHandler = async ({ topic, partition, message }) => {
    const value = message.value?.toString();
    if (!value) return;

    try {
      const eventData = JSON.parse(value);
      const { metadata, status } = eventData;
      const orderId = metadata?.orderId;

      if (!orderId) {
        console.log(`Payment event received without orderId: ${topic}`);
        return;
      }

      console.log(`Processing payment event for order ${orderId}: ${topic}`);

      if (topic === 'payment.success') {
        await orderService.updateOrderStatus(orderId, 'PAID' as OrderStatus);
        console.log(`Order ${orderId} status updated to PAID`);
      } else if (topic === 'payment.failed') {
        await orderService.updateOrderStatus(orderId, 'CANCELLED' as OrderStatus);
        console.log(`Order ${orderId} status updated to CANCELLED (Payment Failed)`);
      }
    } catch (error: any) {
      console.error(`Error processing payment event:`, error.message);
    }
  };

  await startConsumer(groupId, topics, onMessage);
};
