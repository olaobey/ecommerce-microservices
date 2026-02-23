import prisma from '../utils/prisma';
import { CreateProductInput, UpdateProductInput } from '../types/product.types';
import { ImageService } from './image.service';
import { cache } from '../utils/redis';

export class ProductService {
  private imageService: ImageService;

  constructor() {
    this.imageService = new ImageService();
  }

  async createProduct(data: CreateProductInput) {
    const product = await prisma.product.create({
      data,
    });
    // Invalidate product list cache
    await cache.del('products:all');
    return product;
  }

  async getProducts() {
    const cachedProducts = await cache.get('products:all');
    if (cachedProducts) return cachedProducts;

    const products = await prisma.product.findMany();
    await cache.set('products:all', products, 3600); // Cache for 1 hour
    return products;
  }

  async getProductById(id: string) {
    const cachedProduct = await cache.get(`product:${id}`);
    if (cachedProduct) return cachedProduct;

    const product = await prisma.product.findUnique({ where: { id } });
    if (product) {
      await cache.set(`product:${id}`, product, 3600);
    }
    return product;
  }

  async updateProduct(id: string, data: UpdateProductInput) {
    // If images are being updated, check for removals
    if (data.images) {
      const currentProduct = await this.getProductById(id);
      if (currentProduct && currentProduct.images) {
        const newImages = new Set(data.images);
        const imagesToDelete = currentProduct.images.filter((img: string) => !newImages.has(img));
        
        // Delete removed images from Cloudinary
        for (const img of imagesToDelete) {
          await this.imageService.deleteImage(img);
        }
      }
    }

    const updatedProduct = await prisma.product.update({
      where: { id },
      data,
    });

    // Invalidate caches
    await cache.del(`product:${id}`);
    await cache.del('products:all');

    return updatedProduct;
  }

  async deleteProduct(id: string) {
    const product = await this.getProductById(id);
    if (product && product.images) {
      // Delete all images from Cloudinary
      for (const img of product.images) {
        await this.imageService.deleteImage(img);
      }
    }
    const result = await prisma.product.delete({ where: { id } });

    // Invalidate caches
    await cache.del(`product:${id}`);
    await cache.del('products:all');

    return result;
  }
}
