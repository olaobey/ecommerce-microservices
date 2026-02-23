import { Request, Response } from 'express';
import { OrderService } from '../services/order.service';
import { createOrderSchema, updateOrderStatusSchema } from '../schemas/order.schema';

const orderService = new OrderService();

// Schemas - Moved to ../schemas/order.schema.ts
export { createOrderSchema, updateOrderStatusSchema };

export const createOrder = async (req: Request, res: Response) => {
  try {
    const { items } = req.body;
    const userId = req.user.id;

    const order = await orderService.createOrder(userId, items);

    res.status(201).json({ status: 'success', data: { order } });

  } catch (error: any) {
    console.error('Create Order Error:', error);
    if (error.message && (error.message.startsWith('Invalid product') || error.message.startsWith('Insufficient stock'))) {
      return res.status(400).json({ message: error.message });
    }
    res.status(500).json({ message: 'Server error' });
  }
};

export const getOrders = async (req: Request, res: Response) => {
  try {
    const userId = req.user.id;
    const orders = await orderService.getOrders(userId);
    res.status(200).json({ status: 'success', data: { orders } });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

export const getOrderById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const order = await orderService.getOrderById(id, userId);
    res.json({ status: 'success', data: order });
  } catch (err: any) {
    res.status(404).json({ message: err.message });
  }
};

/* DELETE ORDER */
export const deleteOrder = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    await orderService.deleteOrder(id, userId);
    res.json({ status: 'success', message: 'Order cancelled successfully' });
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
};

export const updateOrder = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const order = await orderService.updateOrderStatus(id, status);
    res.json({ status: 'success', data: { order } });
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
};
