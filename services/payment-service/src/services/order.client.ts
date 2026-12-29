import axios from 'axios';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { internalClient } from '../utils/internal-client';

export interface OrderPaymentDetails {
  id: string;
  userId: string;
  status: string;
  /** Reference of the payment that settled the order */
  paymentReference: string | null;
  totalAmount: string;
  currency: string;
}

export const getOrder = async (orderId: string): Promise<OrderPaymentDetails> => {
  try {
    const { data } = await internalClient.get(
      `${env.ORDER_SERVICE_URL}/internal/orders/${encodeURIComponent(orderId)}`,
    );
    return data.data;
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 404) throw new AppError(404, 'Order not found');
    throw new AppError(503, 'Order service is unavailable, please try again');
  }
};
