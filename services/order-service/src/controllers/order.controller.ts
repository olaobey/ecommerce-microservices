import { Request, Response } from 'express';
import { OrderService } from '../services/order.service';

const orderService = new OrderService();

export const createOrder = async (req: Request, res: Response) => {
  const order = await orderService.createOrder(req.user!.id, req.body.items);
  res.status(201).json({ status: 'success', data: { order } });
};

export const getOrders = async (req: Request, res: Response) => {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  res.status(200).json({ status: 'success', data: await orderService.getOrders(req.user!.id, page, limit) });
};

export const getOrderById = async (req: Request, res: Response) => {
  res.json({ status: 'success', data: await orderService.getOrderById(req.params.id, req.user!.id) });
};

export const cancelOrder = async (req: Request, res: Response) => {
  await orderService.cancelOrder(req.params.id, req.user!.id);
  res.json({ status: 'success', message: 'Order cancelled successfully' });
};

export const updateOrder = async (req: Request, res: Response) => {
  const order = await orderService.updateOrderStatus(req.params.id, req.body.status);
  res.json({ status: 'success', data: { order } });
};

export const getPaymentIssues = async (req: Request, res: Response) => {
  const query = req.query as unknown as { status: 'open' | 'resolved' | 'all'; page: number; limit: number };
  res.json({ status: 'success', data: await orderService.listPaymentIssues(query.status, query.page, query.limit) });
};

export const getPaymentDetails = async (req: Request, res: Response) => {
  res.json({ status: 'success', data: await orderService.getPaymentDetails(req.params.id) });
};
