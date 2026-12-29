import nodemailer from 'nodemailer';
import { logger } from '../utils/logger';
import { env } from './env';

export const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  // 465 is TLS from the start; other ports upgrade with STARTTLS
  secure: env.SMTP_PORT === 465,
  requireTLS: env.NODE_ENV === 'production' && env.SMTP_PORT !== 465,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  connectionTimeout: 10_000,
  socketTimeout: 20_000,
});

/** Reports wrong SMTP settings at startup, without stopping the service. */
export const verifyMailer = async () => {
  try {
    await transporter.verify();
    logger.info('SMTP connected');
  } catch (err) {
    logger.error({ err }, 'SMTP connection failed');
  }
};
