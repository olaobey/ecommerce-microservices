import { Request, Response } from 'express';
import { EmailService } from '../services/email.service';
import { sendEmailSchema } from '../schemas/email.schema';

const emailService = new EmailService();

export { sendEmailSchema };

export const sendEmail = async (req: Request, res: Response) => {
  try {
    const { to, subject, text } = req.body;
    const info = await emailService.sendEmail(to, subject, text);

    res.status(200).json({ status: 'success', message: 'Email sent', messageId: info.messageId });
  } catch (error) {
    console.error('Email Send Error:', error);
    res.status(500).json({ message: 'Failed to send email' });
  }
};
