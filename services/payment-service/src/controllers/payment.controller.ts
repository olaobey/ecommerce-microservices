import { Request, Response } from 'express';
import { PaymentService } from '../services/payment.service';
import { initializePaymentSchema } from '../schemas/payment.schema';

const paymentService = new PaymentService();

export { initializePaymentSchema };

export const initializePayment = async (req: Request, res: Response) => {
  try {
    const { email, amount, paymentMethod, userId, metadata, purpose, orderId } = req.body;
    
    // Use userId from req.user if available (from auth middleware), else from body
    const finalUserId = (req as any).user?.id || userId || 'anonymous';

    const responseData = await paymentService.initializePayment(
      finalUserId,
      email,
      amount,
      paymentMethod,
      purpose,
      orderId,
      metadata
    );

    res.status(200).json({ status: 'success', data: responseData });
  } catch (error: any) {
    console.error('Payment Init Error:', error.message);
    res.status(500).json({ message: error.message || 'Payment initialization failed' });
  }
};

export const verifyPayment = async (req: Request, res: Response) => {
  try {
    const { reference } = req.params;
    const responseData = await paymentService.verifyPayment(reference);

    if (responseData.status === 'success') {
       res.status(200).json({ status: 'success', message: 'Payment verified', data: responseData.data });
    } else {
       res.status(400).json({ status: 'error', message: responseData.message || 'Payment failed validation', data: responseData.data });
    }

  } catch (error: any) {
    console.error('Payment Verify Error:', error.message);
    res.status(500).json({ message: error.message || 'Payment verification failed' });
  }
};
