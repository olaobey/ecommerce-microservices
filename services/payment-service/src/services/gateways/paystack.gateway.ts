import { PaymentMethod, Prisma } from '@prisma/client';
import { createHmac } from 'crypto';
import { IncomingHttpHeaders } from 'http';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { gatewayClient, gatewayError, requireSecret, safeEqual } from './http';
import { GatewayResult, InitializeInput, PaymentGateway } from './types';

const BASE_URL = 'https://api.paystack.co';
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

  async parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): Promise<GatewayResult | null> {
    // The signature covers the exact bytes received, so it is computed before parsing.
    const expected = createHmac('sha512', secretKey()).update(rawBody).digest('hex');
    if (!safeEqual(String(headers['x-paystack-signature'] ?? ''), expected)) {
      throw new AppError(401, 'Invalid webhook signature');
    }
    const payload = JSON.parse(rawBody.toString('utf8'));
    return ['charge.success', 'charge.failed'].includes(payload.event) ? toResult(payload.data) : null;
  }
}
