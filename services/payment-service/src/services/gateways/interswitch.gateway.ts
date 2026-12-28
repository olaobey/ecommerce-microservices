import { PaymentMethod, Prisma } from '@prisma/client';
import { IncomingHttpHeaders } from 'http';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';
import { gatewayClient, gatewayError, hmacSha512, requireSecret, safeEqual } from './http';
import { GatewayResult, InitializeInput, InitializeResult, PaymentGateway, WebhookEvent } from './types';

const URLS = {
  test: {
    checkout: 'https://newwebpay-sandbox.interswitchng.com/collections/w/pay',
    api: 'https://sandbox.interswitchng.com',
  },
  live: {
    checkout: 'https://newwebpay.interswitchng.com/collections/w/pay',
    api: 'https://webpay.interswitchng.com',
  },
}[env.INTERSWITCH_MODE];

const NGN = '566';
const toKobo = (amount: Prisma.Decimal) => amount.mul(100).toFixed(0);
const merchantCode = () => requireSecret('Interswitch', env.INTERSWITCH_MERCHANT_CODE);

/** Interswitch Web Checkout (redirect). https://docs.interswitchgroup.com/docs/web-checkout */
export class InterswitchGateway implements PaymentGateway {
  readonly name = PaymentMethod.INTERSWITCH;

  async initialize({ reference, amount, currency, email }: InitializeInput): Promise<InitializeResult> {
    if (currency !== 'NGN') throw new AppError(400, 'Interswitch payments must be in NGN');
    return {
      checkoutForm: {
        method: 'POST',
        action: URLS.checkout,
        // The browser could change these, so the amount is checked again in verify()
        fields: {
          merchant_code: merchantCode(),
          pay_item_id: requireSecret('Interswitch', env.INTERSWITCH_PAY_ITEM_ID),
          txn_ref: reference,
          amount: toKobo(amount),
          currency: NGN,
          cust_email: email,
          site_redirect_url: `${env.PUBLIC_API_URL}/api/payments/interswitch/return`,
        },
      },
    };
  }

  async verify(reference: string, amount: Prisma.Decimal): Promise<GatewayResult> {
    const merchantcode = merchantCode();
    try {
      const { data } = await gatewayClient.get(`${URLS.api}/collections/api/v1/gettransaction.json`, {
        headers: { 'Content-Type': 'application/json' },
        params: { merchantcode, transactionreference: reference, amount: toKobo(amount) },
      });
      // Codes other than 00 include "not found yet" and "in progress", so none of them is final
      if (data?.ResponseCode !== '00') return { reference, status: 'pending' };
      return {
        reference,
        status: 'success',
        amount: new Prisma.Decimal(data.Amount).div(100),
        // The answer has no currency. The merchant account must accept NGN only.
        currency: 'NGN',
        externalRef: data.PaymentReference,
      };
    } catch (err) {
      throw gatewayError('Interswitch', err);
    }
  }

  parseWebhook(rawBody: Buffer, headers: IncomingHttpHeaders): WebhookEvent | null {
    const expected = hmacSha512(requireSecret('Interswitch', env.INTERSWITCH_WEBHOOK_SECRET), rawBody);
    if (!safeEqual(String(headers['x-interswitch-signature'] ?? '').toLowerCase(), expected)) {
      throw new AppError(401, 'Invalid webhook signature');
    }
    const { event, data } = JSON.parse(rawBody.toString('utf8'));
    if (event !== 'TRANSACTION.COMPLETED' || typeof data?.merchantReference !== 'string') return null;
    // Interswitch asks merchants to confirm the result with a server-side query
    return { type: 'payment', reference: data.merchantReference };
  }
}
