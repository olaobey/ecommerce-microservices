import { Request, Response } from 'express';
import { CategoryService } from '../services/category.service';
import { createCategorySchema } from '../schemas/category.schema';

const categoryService = new CategoryService();

export { createCategorySchema };

export const createCategory = async (req: Request, res: Response) => {
  try {
    const category = await categoryService.createCategory(req.body);
    res.status(201).json({ status: 'success', data: { category } });
  } catch (error) {
    console.error('Error creating category:', error);
    res.status(500).json({ message: 'Server error', error: (error as Error).message });
  }
};

export const getCategories = async (_req: Request, res: Response) => {
  try {
    const categories = await categoryService.getCategories();
    res.status(200).json({ status: 'success', data: { categories } });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

export const getCategoryById = async (req: Request, res: Response) => {
    try {
      const category = await categoryService.getCategoryById(req.params.id);
      res.status(200).json({ status: 'success', data: { category } });
    } catch (error) {
      res.status(500).json({ message: 'Server error' });
    }
  };
