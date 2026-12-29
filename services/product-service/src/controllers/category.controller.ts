import { Request, Response } from 'express';
import { CategoryService } from '../services/category.service';
import { AppError } from '../utils/errors';

const categoryService = new CategoryService();

export const createCategory = async (req: Request, res: Response) => {
  res.status(201).json({ status: 'success', data: { category: await categoryService.createCategory(req.body) } });
};

export const getCategories = async (_req: Request, res: Response) => {
  res.status(200).json({ status: 'success', data: { categories: await categoryService.getCategories() } });
};

export const getCategoryById = async (req: Request, res: Response) => {
  const category = await categoryService.getCategoryById(req.params.id);
  if (!category) throw new AppError(404, 'Category not found');
  res.status(200).json({ status: 'success', data: { category } });
};
