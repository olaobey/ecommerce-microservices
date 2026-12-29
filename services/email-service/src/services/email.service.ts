import { transporter } from '../config/email';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export class EmailService {
  async sendEmail(to: string, subject: string, text: string) {
    const info = await transporter.sendMail({
      from: { name: 'E-commerce App', address: env.MAIL_FROM || env.SMTP_USER || 'no-reply@localhost' },
      to,
      subject,
      text,
    });
    logger.info({ messageId: info.messageId }, 'email sent');
    return info;
  }
}
