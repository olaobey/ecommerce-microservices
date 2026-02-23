import { EachMessageHandler } from 'kafkajs';
import { startConsumer } from '../utils/kafka';
import { EmailService } from '../services/email.service';

const emailService = new EmailService();

export const initializePaymentConsumer = async () => {
  const topics = ['payment.success', 'payment.failed', 'payment.pending'];
  const groupId = 'email-service-group';

  const onMessage: EachMessageHandler = async ({ topic, partition, message }) => {
    const value = message.value?.toString();
    if (!value) return;

    try {
      const eventData = JSON.parse(value);
      const { metadata, status, amount, currency, reference, type } = eventData;
      const email = metadata?.email;

      if (!email) {
        console.log(`Payment event received without email: ${topic}`);
        return;
      }

      console.log(`Processing payment notification for ${email}: ${topic}`);

      let subject = '';
      let text = '';

      switch (topic) {
        case 'payment.success':
          subject = type === 'DEBIT' ? 'Wallet Debit Successful' : 'Payment Successful';
          text = type === 'DEBIT' 
            ? `Your wallet has been debited with ${currency} ${amount}. Reference: ${reference}`
            : `Your payment of ${currency} ${amount} was successful. Reference: ${reference}`;
          break;
        case 'payment.failed':
          subject = type === 'DEBIT' ? 'Wallet Debit Failed' : 'Payment Failed';
          text = type === 'DEBIT'
            ? `Your wallet debit of ${currency} ${amount} failed. Reference: ${reference}`
            : `Your payment of ${currency} ${amount} failed. Reference: ${reference}`;
          break;
        case 'payment.pending':
          subject = type === 'DEBIT' ? 'Wallet Debit Pending' : 'Payment Pending';
          text = `Your payment/debit of ${currency} ${amount} is pending. Reference: ${reference}`;
          break;
      }

      await emailService.sendEmail(email, subject, text);
      console.log(`Email sent to ${email} for transaction ${reference}`);
    } catch (error: any) {
      console.error(`Error processing payment notification:`, error.message);
    }
  };

  await startConsumer(groupId, topics, onMessage);
};
