import { PaymentMethod, Prisma } from '@prisma/client';
import { IncomingHttpHeaders } from 'http';

export interface InitializeInput {
  /** Our own unique reference, saved before the provider is called */
  reference: string;
  amount: Prisma.Decimal;
  currency: string;
  email: string;
  description?: string;
}

/** What a provider says about a payment, in one common form. */
export interface GatewayResult {
  reference: string;
  status: 'success' | 'failed' | 'pending';
  amount?: Prisma.Decimal;
  currency?: string;
  externalRef?: string;
}

/** Gateways only talk to the provider. They never change our own records. */
export interface PaymentGateway {
  readonly name: PaymentMethod;
  initialize(input: InitializeInput): Promise<{ authorizationUrl: string }>;
  verify(reference: string): Promise<GatewayResult>;
  /** Checks authenticity first and throws if it cannot be proven. Returns null for irrelevant events. */
  parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): Promise<GatewayResult | null>;
}
