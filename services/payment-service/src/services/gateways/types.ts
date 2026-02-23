import { PaymentMethod, Transaction } from '@prisma/client';

export interface InitializePaymentResponse {
  reference: string;
  authorizationUrl: string;
  externalRef?: string;
  data?: any;
}

export interface VerifyPaymentResponse {
  status: 'success' | 'failed' | 'pending';
  message: string;
  transaction?: Transaction;
  data?: any;
}

export interface PaymentGateway {
  name: PaymentMethod;
  initializePayment(userId: string, amount: number, email: string, metadata?: any): Promise<InitializePaymentResponse>;
  verifyPayment(reference: string): Promise<VerifyPaymentResponse>;
  handleWebhook(payload: any, signature?: string): Promise<VerifyPaymentResponse>;
}
