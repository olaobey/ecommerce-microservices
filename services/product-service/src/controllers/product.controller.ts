import { Request, Response } from 'express';
import { ProductService } from '../services/product.service';
import { createProductSchema, updateProductSchema } from '../schemas/product.schema';

import { ImageService } from '../services/image.service';

const productService = new ProductService();
const imageService = new ImageService();

export { createProductSchema, updateProductSchema };

export const createProduct = async (req: Request, res: Response) => {
  try {
    const files = req.files as Express.Multer.File[];
    let imageUrls: string[] = [];

    if (files && files.length > 0) {
      imageUrls = await imageService.uploadImages(files);
    }

    const productData = {
      ...req.body,
      images: imageUrls,
    };

    const product = await productService.createProduct(productData);
    res.status(201).json({ status: 'success', data: { product } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const getProducts = async (_req: Request, res: Response) => {
  try {
    const products = await productService.getProducts();
    res.status(200).json({ status: 'success', data: { products } });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

export const getProduct = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const product = await productService.getProductById(id);

    if (!product) {
      res.status(404).json({ message: 'Product not found' });
      return;
    }

    res.status(200).json({ status: 'success', data: { product } });
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};

export const updateProduct = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const files = req.files as Express.Multer.File[];
    let imageUrls: string[] | undefined;

    // If new files are uploaded, use them to replace the images
    if (files && files.length > 0) {
      imageUrls = await imageService.uploadImages(files);
    }

    const updateData = {
      ...req.body,
      ...(imageUrls && { images: imageUrls }),
    };

    const product = await productService.updateProduct(id, updateData);
    res.status(200).json({ status: 'success', data: { product } });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

export const deleteProduct = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await productService.deleteProduct(id);
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
};
