import { env } from '../config/env';
import { internalClient } from '../utils/internal-client';
import { CODE_TTL_MINUTES } from '../utils/token.utils';

const greeting = (name?: string | null) => `Hello ${name || 'there'},`;
const signature = 'Best regards,\nE-commerce Team';

export class EmailClient {
  private async send(to: string, subject: string, text: string): Promise<void> {
    await internalClient.post(`${env.EMAIL_SERVICE_URL}/internal/notifications/send`, { to, subject, text });
  }

  sendVerificationEmail(to: string, code: string, name?: string | null) {
    return this.send(
      to,
      'Verify Your Email Address',
      `${greeting(name)}\n\nThank you for registering! Your verification code is: ${code}\n\nThis code will expire in ${CODE_TTL_MINUTES} minutes.\n\nIf you didn't request this, please ignore this email.\n\n${signature}`,
    );
  }

  sendPasswordResetEmail(to: string, code: string, name?: string | null) {
    return this.send(
      to,
      'Reset Your Password',
      `${greeting(name)}\n\nYou requested to reset your password. Use the code below to reset it:\n\n${code}\n\nThis code will expire in ${CODE_TTL_MINUTES} minutes.\n\nIf you didn't request this, please ignore this email.\n\n${signature}`,
    );
  }

  sendWelcomeEmail(to: string, name?: string | null) {
    return this.send(
      to,
      'Welcome to E-commerce!',
      `${greeting(name)}\n\nWelcome to our platform! Your email has been successfully verified.\n\nYou can now enjoy all the features of our e-commerce platform.\n\n${signature}`,
    );
  }
}
