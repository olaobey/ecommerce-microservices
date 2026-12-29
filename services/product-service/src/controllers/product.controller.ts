import { Request, Response } from 'express';
import { ListProductsQuery } from '../schemas/product.schema';
import { ImageService } from '../services/image.service';
import { ProductService } from '../services/product.service';

const productService = new ProductService();
const imageService = new ImageService();

const uploadedFiles = (req: Request) => (req.files as Express.Multer.File[] | undefined) ?? [];

/** Saves with the uploaded images, and removes them again if saving fails. */
const withImages = async <T>(req: Request, save: (images: string[]) => Promise<T>): Promise<T> => {
  const images = await imageService.uploadImages(uploadedFiles(req));
  try {
    return await save(images);
  } catch (err) {
    await imageService.deleteImages(images);
    throw err;
  }
};

export const createProduct = async (req: Request, res: Response) => {
  const product = await withImages(req, (images) => productService.createProduct({ ...req.body, images }));
  res.status(201).json({ status: 'success', data: { product } });
};

export const getProducts = async (req: Request, res: Response) => {
  const query = req.query as unknown as ListProductsQuery;
  res.status(200).json({ status: 'success', data: await productService.getProducts(query) });
};

export const getProduct = async (req: Request, res: Response) => {
  res.status(200).json({ status: 'success', data: { product: await productService.getProductById(req.params.id) } });
};

export const updateProduct = async (req: Request, res: Response) => {
  // New files replace the existing images
  const product = await withImages(req, (images) =>
    productService.updateProduct(req.params.id, { ...req.body, ...(images.length > 0 && { images }) }),
  );
  res.status(200).json({ status: 'success', data: { product } });
};

export const deleteProduct = async (req: Request, res: Response) => {
  await productService.deleteProduct(req.params.id);
  res.status(204).send();
};
