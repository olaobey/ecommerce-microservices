import { Product } from '@prisma/client';
import { CreateProductInput, UpdateProductInput } from '../types/product.types';
import { AppError } from '../utils/errors';
import prisma from '../utils/prisma';
import { cache } from '../utils/redis';
import { ImageService } from './image.service';

const CACHE_TTL_SECONDS = 300;

/** Prices are exact decimals in the database and plain numbers in the public API. */
const toResponse = (product: Product) => ({ ...product, price: product.price.toNumber() });
type ProductResponse = ReturnType<typeof toResponse>;

export class ProductService {
  private imageService = new ImageService();

  async createProduct(data: CreateProductInput) {
    const product = await prisma.product.create({ data });
    await cache.del('products:all');
    return toResponse(product);
  }

  async getProducts() {
    const cached = await cache.get<ProductResponse[]>('products:all');
    if (cached) return cached;

    const products = (await prisma.product.findMany({ orderBy: { createdAt: 'desc' } })).map(toResponse);
    await cache.set('products:all', products, CACHE_TTL_SECONDS);
    return products;
  }

  async getProductById(id: string) {
    const cached = await cache.get<ProductResponse>(`product:${id}`);
    if (cached) return cached;

    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) throw new AppError(404, 'Product not found');

    const response = toResponse(product);
    await cache.set(`product:${id}`, response, CACHE_TTL_SECONDS);
    return response;
  }

  async updateProduct(id: string, data: UpdateProductInput) {
    const current = await prisma.product.findUnique({ where: { id }, select: { images: true } });
    if (!current) throw new AppError(404, 'Product not found');

    const updated = await prisma.product.update({ where: { id }, data });
    await cache.del(`product:${id}`, 'products:all');

    // Images are removed only once the database no longer refers to them
    await this.imageService.deleteImages(current.images.filter((image) => !updated.images.includes(image)));
    return toResponse(updated);
  }

  async deleteProduct(id: string) {
    const deleted = await prisma.product.delete({ where: { id } });
    await cache.del(`product:${id}`, 'products:all');
    await this.imageService.deleteImages(deleted.images);
  }
}
