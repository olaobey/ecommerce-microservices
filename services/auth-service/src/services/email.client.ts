import axios from 'axios';

const EMAIL_SERVICE_URL = process.env.EMAIL_SERVICE_URL || 'http://localhost:3005/api/notifications';

export class EmailClient {
  /**
   * Send verification email with code
   */
  async sendVerificationEmail(to: string, code: string, name?: string): Promise<void> {
    try {
      const subject = 'Verify Your Email Address';
      const text = `Hello ${name || 'there'},\n\nThank you for registering! Your verification code is: ${code}\n\nThis code will expire in 15 minutes.\n\nIf you didn't request this, please ignore this email.\n\nBest regards,\nE-commerce Team`;

      await axios.post(`${EMAIL_SERVICE_URL}/send`, {
        to,
        subject,
        text,
      });
    } catch (error) {
      console.error('Failed to send verification email:', error);
      throw new Error('Failed to send verification email');
    }
  }

  /**
   * Send password reset email with code
   */
  async sendPasswordResetEmail(to: string, code: string, name?: string): Promise<void> {
    try {
      const subject = 'Reset Your Password';
      const text = `Hello ${name || 'there'},\n\nYou requested to reset your password. Use the code below to reset it:\n\n${code}\n\nThis code will expire in 15 minutes.\n\nIf you didn't request this, please ignore this email.\n\nBest regards,\nE-commerce Team`;

      await axios.post(`${EMAIL_SERVICE_URL}/send`, {
        to,
        subject,
        text,
      });
    } catch (error) {
      console.error('Failed to send password reset email:', error);
      throw new Error('Failed to send password reset email');
    }
  }

  /**
   * Send welcome email after verification
   */
  async sendWelcomeEmail(to: string, name?: string): Promise<void> {
    try {
      const subject = 'Welcome to E-commerce!';
      const text = `Hello ${name || 'there'},\n\nWelcome to our platform! Your email has been successfully verified.\n\nYou can now enjoy all the features of our e-commerce platform.\n\nBest regards,\nE-commerce Team`;

      await axios.post(`${EMAIL_SERVICE_URL}/send`, {
        to,
        subject,
        text,
      });
    } catch (error) {
      console.error('Failed to send welcome email:', error);
      // Don't throw error for welcome email
    }
  }
}
