import axios from 'axios';
import { env } from '../config/env';
import { OrderItemInput } from '../types/order.types';
import { AppError } from '../utils/errors';
import { internalClient } from '../utils/internal-client';

export interface ProductQuote {
  id: string;
  name: string;
  price: string;
}

const url = (path: string) => `${env.PRODUCT_SERVICE_URL}/internal${path}`;

export const quoteProducts = async (productIds: string[]): Promise<ProductQuote[]> => {
  try {
    const { data } = await internalClient.post(url('/products/quote'), { productIds });
    return data.data.products;
  } catch {
    throw new AppError(503, 'Product service is unavailable, please try again');
  }
};

/** Throws a 400 when stock is refused. Any other error means the outcome is unknown. */
export const reserveStock = async (orderId: string, items: OrderItemInput[]): Promise<void> => {
  try {
    await internalClient.post(url('/reservations'), { orderId, items });
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 409) {
      throw new AppError(400, err.response.data?.message ?? 'Insufficient stock', 'INSUFFICIENT_STOCK');
    }
    throw err;
  }
};

export const releaseStock = async (orderId: string): Promise<void> => {
  await internalClient.post(url(`/reservations/${orderId}/release`));
};
