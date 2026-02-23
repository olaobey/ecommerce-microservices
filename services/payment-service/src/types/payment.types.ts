export interface CreateWalletInput {
  userId: string;
  currency?: string;
}

export interface CreditWalletInput {
  userId: string;
  amount: number;
  description?: string;
  reference: string;
}

export interface DebitWalletInput {
  userId: string;
  amount: number;
  description?: string;
  reference: string;
}

export enum PaymentPurpose {
  TOP_UP = 'TOP_UP',
  ORDER_PAYMENT = 'ORDER_PAYMENT',
}

export interface InitializePaymentInput {
  userId: string;
  amount: number;
  email: string;
  paymentMethod: 'PAYSTACK' | 'FLUTTERWAVE' | 'INTERSWITCH' | 'WALLET' | 'BANK_TRANSFER';
  purpose: PaymentPurpose;
  orderId?: string;
  metadata?: any;
}

export interface VerifyPaymentInput {
  reference: string;
  paymentMethod: 'PAYSTACK' | 'FLUTTERWAVE' | 'INTERSWITCH';
}

export interface BankTransferInput {
  userId: string;
  amount: number;
  accountNumber: string;
  accountName: string;
  bankName: string;
  reference: string;
}

export interface TransactionQueryParams {
  userId?: string;
  status?: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  paymentMethod?: 'WALLET' | 'PAYSTACK' | 'FLUTTERWAVE' | 'INTERSWITCH' | 'BANK_TRANSFER';
  page?: number;
  limit?: number;
}
