import { Request, Response } from 'express';
import { PaymentService } from '../services/payment.service';
import { PaymentMethod } from '@prisma/client';

const paymentService = new PaymentService();

export const handleWebhook = async (req: Request, res: Response) => {
  try {
    const gateway = req.params.gateway.toUpperCase() as PaymentMethod;
    const payload = req.body;
    
    // Gateway-specific signature headers
    let signature: string | undefined;
    if (gateway === PaymentMethod.PAYSTACK) {
      signature = req.headers['x-paystack-signature'] as string;
    } else if (gateway === PaymentMethod.FLUTTERWAVE) {
      signature = req.headers['verif-hash'] as string;
    }

    console.log(`Received webhook for gateway: ${gateway}`);
    
    const response = await paymentService.handleGatewayWebhook(gateway, payload, signature);

    res.status(200).json({ status: 'success', message: 'Webhook processed', data: response });
  } catch (error: any) {
    console.error('Webhook Error:', error.message);
    res.status(400).json({ message: error.message || 'Webhook processing failed' });
  }
};
