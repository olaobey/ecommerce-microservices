import { PaymentMethod, Prisma } from '@prisma/client';
import { IncomingHttpHeaders } from 'http';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { gatewayClient, gatewayError, refundError, requireSecret, safeEqual } from './http';
import {
  GatewayResult,
  InitializeInput,
  PaymentGateway,
  RefundInput,
  RefundRejected,
  RefundResult,
  WebhookEvent,
} from './types';

const BASE_URL = 'https://api.flutterwave.com/v3';
const authorization = () => ({
  Authorization: `Bearer ${requireSecret('Flutterwave', env.FLUTTERWAVE_SECRET_KEY)}`,
});

const toRefundResult = (data: any): RefundResult => {
  const status = String(data?.status ?? '');
  return {
    status: status.startsWith('completed') ? 'success' : status.startsWith('failed') ? 'failed' : 'pending',
    externalRef: data?.id?.toString(),
  };
};

export class FlutterwaveGateway implements PaymentGateway {
  readonly name = PaymentMethod.FLUTTERWAVE;

  async initialize({ reference, amount, currency, email, description }: InitializeInput) {
    const headers = authorization();
    try {
      const { data } = await gatewayClient.post(
        `${BASE_URL}/payments`,
        {
          tx_ref: reference,
          amount: amount.toFixed(2),
          currency,
          redirect_url: `${env.FRONTEND_URL}/payment/verify`,
          customer: { email },
          customizations: { title: 'E-commerce Payment', description, logo: env.LOGO_URL },
        },
        { headers },
      );
      return { authorizationUrl: data.data.link as string };
    } catch (err) {
      throw gatewayError('Flutterwave', err);
    }
  }

  async verify(reference: string): Promise<GatewayResult> {
    const headers = authorization();
    try {
      const { data } = await gatewayClient.get(`${BASE_URL}/transactions/verify_by_reference`, {
        headers,
        params: { tx_ref: reference },
      });
      const payment = data.data;
      return {
        reference: payment.tx_ref,
        status: payment.status === 'successful' ? 'success' : payment.status === 'failed' ? 'failed' : 'pending',
        amount: new Prisma.Decimal(payment.amount),
        currency: payment.currency,
        externalRef: payment.id?.toString(),
      };
    } catch (err: any) {
      // Flutterwave does not know the reference until the customer attempts to pay
      if ([400, 404].includes(err?.response?.status)) return { reference, status: 'pending' };
      throw gatewayError('Flutterwave', err);
    }
  }

  parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): WebhookEvent | null {
    const expected = requireSecret('Flutterwave', env.FLUTTERWAVE_WEBHOOK_HASH);
    if (!safeEqual(String(headers['verif-hash'] ?? ''), expected)) {
      throw new AppError(401, 'Invalid webhook signature');
    }
    // The hash is a fixed password and does not cover the body, so only the reference is
    // used and the caller asks the API what really happened. Refunds are polled instead.
    const reference = JSON.parse(rawBody.toString('utf8')).data?.tx_ref;
    return typeof reference === 'string' ? { type: 'payment', reference } : null;
  }

  async refund({ paymentExternalRef, amount, refundReference }: RefundInput): Promise<RefundResult> {
    const headers = authorization();
    if (!paymentExternalRef) throw new RefundRejected('The Flutterwave transaction ID is unknown');
    try {
      const { data } = await gatewayClient.post(
        `${BASE_URL}/transactions/${encodeURIComponent(paymentExternalRef)}/refund`,
        { amount: amount.toNumber(), comments: refundReference },
        { headers },
      );
      return toRefundResult(data.data);
    } catch (err) {
      throw refundError('Flutterwave', err);
    }
  }

  async findRefund({ refundExternalRef }: RefundInput): Promise<RefundResult | null> {
    // Without an ID there is nothing to look up: an administrator has to check the dashboard
    if (!refundExternalRef) return { status: 'pending' };
    const headers = authorization();
    try {
      const { data } = await gatewayClient.get(`${BASE_URL}/refunds/${encodeURIComponent(refundExternalRef)}`, {
        headers,
      });
      return toRefundResult(data.data);
    } catch (err) {
      throw gatewayError('Flutterwave', err);
    }
  }
}
