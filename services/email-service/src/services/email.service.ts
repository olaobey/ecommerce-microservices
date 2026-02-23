import { transporter } from '../config/email';

export class EmailService {
  async sendEmail(to: string, subject: string, text: string) {
    const info = await transporter.sendMail({
      from: `"E-commerce App" <${process.env.SMTP_USER}>`,
      to,
      subject,
      text,
    });
    console.log('Message sent: %s', info.messageId);
    return info;
  }
}
