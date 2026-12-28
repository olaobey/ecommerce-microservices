import { Request, Response } from 'express';
import { EmailService } from '../services/email.service';

const emailService = new EmailService();

export const sendEmail = async (req: Request, res: Response) => {
  const { to, subject, text } = req.body;
  const info = await emailService.sendEmail(to, subject, text);
  res.status(200).json({ status: 'success', message: 'Email sent', messageId: info.messageId });
};
