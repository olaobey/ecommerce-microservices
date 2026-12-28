import { PaymentMethod, Prisma } from '@prisma/client';
import { IncomingHttpHeaders } from 'http';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { gatewayClient, gatewayError, requireSecret, safeEqual } from './http';
import { GatewayResult, InitializeInput, PaymentGateway } from './types';

const BASE_URL = 'https://api.flutterwave.com/v3';
const authorization = () => ({
  Authorization: `Bearer ${requireSecret('Flutterwave', env.FLUTTERWAVE_SECRET_KEY)}`,
});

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

  async parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): Promise<GatewayResult | null> {
    const expected = requireSecret('Flutterwave', env.FLUTTERWAVE_WEBHOOK_HASH);
    if (!safeEqual(String(headers['verif-hash'] ?? ''), expected)) {
      throw new AppError(401, 'Invalid webhook signature');
    }
    const payload = JSON.parse(rawBody.toString('utf8'));
    const reference = payload.data?.tx_ref;
    if (typeof reference !== 'string') return null;
    // The hash is a fixed password and does not cover the body, so ask the API what really happened.
    return this.verify(reference);
  }
}
