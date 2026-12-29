import { PaymentMethod, Prisma } from '@prisma/client';
import { IncomingHttpHeaders } from 'http';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { gatewayClient, gatewayError, hmacSha512, refundError, requireSecret, safeEqual } from './http';
import { GatewayResult, InitializeInput, PaymentGateway, RefundInput, RefundResult, WebhookEvent } from './types';

const BASE_URL = 'https://api.paystack.co';
const MAX_WEBHOOK_AGE_SECONDS = 300;
const secretKey = () => requireSecret('Paystack', env.PAYSTACK_SECRET_KEY);
const authorization = () => ({ Authorization: `Bearer ${secretKey()}` });

const toResult = (data: any): GatewayResult => ({
  reference: data.reference,
  // Anything not final, such as "abandoned" or "ongoing", can still be completed by the customer
  status: data.status === 'success' ? 'success' : ['failed', 'reversed'].includes(data.status) ? 'failed' : 'pending',
  amount: new Prisma.Decimal(data.amount).div(100),
  currency: data.currency,
  externalRef: data.id?.toString(),
});

const toRefundResult = (data: any): RefundResult => ({
  // "needs-attention" is waiting for bank details in the Paystack dashboard
  status: data.status === 'processed' ? 'success' : data.status === 'failed' ? 'failed' : 'pending',
  externalRef: data.id?.toString(),
});

export class PaystackGateway implements PaymentGateway {
  readonly name = PaymentMethod.PAYSTACK;

  async initialize({ reference, amount, currency, email }: InitializeInput) {
    const headers = authorization();
    try {
      const { data } = await gatewayClient.post(
        `${BASE_URL}/transaction/initialize`,
        // Paystack expects an integer number of kobo
        { reference, email, currency, amount: amount.mul(100).toNumber() },
        { headers },
      );
      return { authorizationUrl: data.data.authorization_url as string };
    } catch (err) {
      throw gatewayError('Paystack', err);
    }
  }

  async verify(reference: string): Promise<GatewayResult> {
    const headers = authorization();
    try {
      const { data } = await gatewayClient.get(`${BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`, {
        headers,
      });
      return toResult(data.data);
    } catch (err) {
      throw gatewayError('Paystack', err);
    }
  }

  private isAuthentic(rawBody: Buffer, headers: IncomingHttpHeaders): boolean {
    // Newer scheme: t=<unix seconds>,v1=<key id>:<signature>[,v1=...]
    const current = headers['paystack-signature'];
    if (env.PAYSTACK_WEBHOOK_SECRET && typeof current === 'string') {
      const parts = current.split(',').map((part) => part.trim());
      const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2) ?? '';
      if (Math.abs(Date.now() / 1000 - Number(timestamp)) > MAX_WEBHOOK_AGE_SECONDS || !timestamp) return false;
      const expected = hmacSha512(env.PAYSTACK_WEBHOOK_SECRET, Buffer.concat([Buffer.from(`${timestamp}.`), rawBody]));
      return parts
        .filter((part) => part.startsWith('v1='))
        .some((part) => safeEqual(part.slice(part.indexOf(':') + 1), expected));
    }
    // Older scheme, deprecated by Paystack but still sent. Computed over the exact bytes received.
    return safeEqual(String(headers['x-paystack-signature'] ?? ''), hmacSha512(secretKey(), rawBody));
  }

  parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): WebhookEvent | null {
    if (!this.isAuthentic(rawBody, headers)) throw new AppError(401, 'Invalid webhook signature');

    const { event, data } = JSON.parse(rawBody.toString('utf8'));
    if (event === 'charge.success' || event === 'charge.failed') {
      return { type: 'payment', reference: data.reference, payment: toResult(data) };
    }
    if (typeof event === 'string' && event.startsWith('refund.') && data?.transaction_reference) {
      return { type: 'refund', reference: data.transaction_reference };
    }
    return null;
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    const headers = authorization();
    try {
      const { data } = await gatewayClient.post(
        `${BASE_URL}/refund`,
        {
          transaction: input.reference,
          amount: input.amount.mul(100).toNumber(),
          // Paystack never makes two refunds with one reference, so repeating this call is safe
          reference: input.refundReference,
        },
        { headers },
      );
      return toRefundResult(data.data);
    } catch (err: any) {
      if (err?.response?.status === 409) return (await this.findRefund(input)) ?? { status: 'pending' };
      throw refundError('Paystack', err);
    }
  }

  async findRefund({ refundReference }: RefundInput): Promise<RefundResult | null> {
    const headers = authorization();
    try {
      const { data } = await gatewayClient.get(`${BASE_URL}/refund`, {
        headers,
        params: { reference: refundReference },
      });
      return data.data?.[0] ? toRefundResult(data.data[0]) : null;
    } catch (err) {
      throw gatewayError('Paystack', err);
    }
  }
}
