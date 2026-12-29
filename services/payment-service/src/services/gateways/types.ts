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

/** Either a page to open, or a form that the browser must submit. */
export interface InitializeResult {
  authorizationUrl?: string;
  checkoutForm?: { method: 'POST'; action: string; fields: Record<string, string> };
}

/** What a provider says about a payment, in one common form. */
export interface GatewayResult {
  reference: string;
  status: 'success' | 'failed' | 'pending';
  amount?: Prisma.Decimal;
  currency?: string;
  externalRef?: string;
}

/** An authentic webhook. `payment` is present only when the signature covers its contents. */
export type WebhookEvent =
  { type: 'payment'; reference: string; payment?: GatewayResult } | { type: 'refund'; reference: string };

export interface RefundInput {
  /** Our own unique reference for this refund attempt */
  refundReference: string;
  /** Reference of the payment being refunded */
  reference: string;
  /** The provider's ID of that payment */
  paymentExternalRef: string | null;
  /** The provider's ID of the refund, once known */
  refundExternalRef: string | null;
  amount: Prisma.Decimal;
}

export interface RefundResult {
  status: 'success' | 'failed' | 'pending';
  externalRef?: string;
}

/** Gateways only talk to the provider. They never change our own records. */
export interface PaymentGateway {
  readonly name: PaymentMethod;
  initialize(input: InitializeInput): Promise<InitializeResult>;
  verify(reference: string, amount: Prisma.Decimal): Promise<GatewayResult>;
  /** Checks authenticity first and throws if it cannot be proven. Returns null for irrelevant events. */
  parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): WebhookEvent | null;
  /** Absent when the provider's refunds are not supported. Throws `RefundRejected` on a definite no. */
  refund?(input: RefundInput): Promise<RefundResult>;
  /** Asks for the state of a refund. Returns null when the provider does not know it. */
  findRefund?(input: RefundInput): Promise<RefundResult | null>;
}

/** The provider certainly did not make the refund. Any other error leaves the outcome unknown. */
export class RefundRejected extends Error {}
