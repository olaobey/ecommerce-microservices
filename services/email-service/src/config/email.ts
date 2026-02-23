import nodemailer from 'nodemailer';

const SMTP_USER = process.env.SMTP_USER!;
const SMTP_PASS = process.env.SMTP_PASS!;

// Create transporter (Gmail)
export const transporter = nodemailer.createTransport({
  service: 'gmail', // Gmail handles host + port internally
  auth: {
    user: SMTP_USER,       // your gmail address
    pass: SMTP_PASS,       // Gmail App Password (NOT normal password)
  },
});

// Verify connection on startup (VERY helpful)
export const verifyMailer = async () => {
  try {
    await transporter.verify();
    console.log('✅ Gmail SMTP connected successfully');
  } catch (error) {
    console.error('❌ Gmail SMTP connection failed:', error);
    throw error;
  }
};