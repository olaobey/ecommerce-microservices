import { PaymentMethod } from '@prisma/client';
import { PaymentGateway } from './types';
import { PaystackGateway } from './paystack.gateway';
import { FlutterwaveGateway } from './flutterwave.gateway';
import { InterswitchGateway } from './interswitch.gateway';

export class PaymentGatewayFactory {
  private static gateways: Map<PaymentMethod, PaymentGateway> = new Map();

  static getGateway(method: PaymentMethod): PaymentGateway {
    if (this.gateways.size === 0) {
      this.initialize();
    }

    const gateway = this.gateways.get(method);
    if (!gateway) {
      throw new Error(`Payment method ${method} is not supported or implemented.`);
    }

    return gateway;
  }

  private static initialize() {
    this.registerGateway(new PaystackGateway());
    this.registerGateway(new FlutterwaveGateway());
    this.registerGateway(new InterswitchGateway());
  }

  static registerGateway(gateway: PaymentGateway) {
    this.gateways.set(gateway.name, gateway);
  }
}
