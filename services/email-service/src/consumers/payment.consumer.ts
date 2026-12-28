import { paymentEventSchema } from '../schemas/email.schema';
import { EmailService } from '../services/email.service';
import { startConsumer } from '../utils/kafka';
import { logger } from '../utils/logger';
import { cache } from '../utils/redis';

const emailService = new EmailService();
const DEDUPE_TTL_SECONDS = 7 * 24 * 60 * 60;

export const handlePaymentEvent = async (payload: unknown, topic: string) => {
  const event = paymentEventSchema.parse(payload);
  if (!event.email) return;

  // Events can be delivered more than once
  const key = `email:event:${event.eventId}`;
  if (await cache.get(key)) {
    logger.info({ eventId: event.eventId }, 'duplicate event skipped');
    return;
  }

  const isDebit = event.type === 'DEBIT';
  const money = `${event.currency} ${event.amount}`;
  const reference = `Reference: ${event.reference}`;

  if (topic === 'payment.success') {
    await emailService.sendEmail(
      event.email,
      isDebit ? 'Wallet Debit Successful' : 'Payment Successful',
      isDebit
        ? `Your wallet has been debited with ${money}. ${reference}`
        : `Your payment of ${money} was successful. ${reference}`,
    );
  } else if (topic === 'payment.refunded') {
    await emailService.sendEmail(
      event.email,
      'Refund Processed',
      event.destination === 'WALLET'
        ? `${money} has been returned to your wallet. ${reference}`
        : `We have refunded ${money} to your original payment method. Your bank may need up to 10 business days to show it. ${reference}`,
    );
  } else {
    await emailService.sendEmail(
      event.email,
      isDebit ? 'Wallet Debit Failed' : 'Payment Failed',
      `Your ${isDebit ? 'wallet debit' : 'payment'} of ${money} failed. ${reference}`,
    );
  }
  await cache.set(key, true, DEDUPE_TTL_SECONDS);
};

export const startPaymentConsumer = () =>
  startConsumer('email-service-group', ['payment.success', 'payment.failed', 'payment.refunded'], handlePaymentEvent);
