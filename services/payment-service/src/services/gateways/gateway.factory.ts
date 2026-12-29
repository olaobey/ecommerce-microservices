import { PaymentMethod } from '@prisma/client';
import { AppError } from '../../utils/errors';
import { FlutterwaveGateway } from './flutterwave.gateway';
import { InterswitchGateway } from './interswitch.gateway';
import { PaystackGateway } from './paystack.gateway';
import { PaymentGateway } from './types';

const gateways = new Map<string, PaymentGateway>(
  [new PaystackGateway(), new FlutterwaveGateway(), new InterswitchGateway()].map((gateway) => [gateway.name, gateway]),
);

export const getGateway = (method: PaymentMethod | string): PaymentGateway => {
  const gateway = gateways.get(method);
  if (!gateway) throw new AppError(400, 'Payment method is not supported');
  return gateway;
};
