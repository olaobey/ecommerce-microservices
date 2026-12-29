import { paymentEventSchema, refundEventSchema } from '../schemas/order.schema';
import { OrderService } from '../services/order.service';
import { startConsumer } from '../utils/kafka';

const orderService = new OrderService();

export const handlePaymentEvent = async (payload: unknown, topic: string) => {
  if (topic === 'payment.refunded') {
    await orderService.resolvePaymentIssue(refundEventSchema.parse(payload));
    return;
  }
  const event = paymentEventSchema.parse(payload);
  if (event.purpose !== 'ORDER_PAYMENT' || !event.orderId) return;
  await orderService.applyPayment({ ...event, orderId: event.orderId });
};

/**
 * Failed payments are not consumed: the order stays PENDING so that the customer
 * can try again, and it expires if nobody pays.
 */
export const startPaymentConsumer = () =>
  startConsumer('order-service-group', ['payment.success', 'payment.refunded'], handlePaymentEvent);
