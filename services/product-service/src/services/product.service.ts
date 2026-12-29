import { Prisma, Product } from '@prisma/client';
import { ListProductsQuery } from '../schemas/product.schema';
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
    return toResponse(product);
  }

  async getProducts({ page, limit, categoryId, search, includeInactive }: ListProductsQuery) {
    const where: Prisma.ProductWhereInput = {
      ...(!includeInactive && { isActive: true }),
      categoryId,
      ...(search && { name: { contains: search, mode: 'insensitive' } }),
    };
    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        // The ID makes the order stable when several products share a timestamp
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.product.count({ where }),
    ]);
    return {
      products: products.map(toResponse),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /** Inactive products are hidden, exactly as if they did not exist. */
  async getProductById(id: string) {
    let product = await cache.get<ProductResponse>(`product:${id}`);
    if (!product) {
      const stored = await prisma.product.findUnique({ where: { id } });
      if (stored) {
        product = toResponse(stored);
        await cache.set(`product:${id}`, product, CACHE_TTL_SECONDS);
      }
    }
    if (!product?.isActive) throw new AppError(404, 'Product not found');
    return product;
  }

  async updateProduct(id: string, data: UpdateProductInput) {
    const current = await prisma.product.findUnique({ where: { id }, select: { images: true } });
    if (!current) throw new AppError(404, 'Product not found');

    const updated = await prisma.product.update({ where: { id }, data });
    await cache.del(`product:${id}`);

    // Images are removed only once the database no longer refers to them
    await this.imageService.deleteImages(current.images.filter((image) => !updated.images.includes(image)));
    return toResponse(updated);
  }

  async deleteProduct(id: string) {
    const deleted = await prisma.product.delete({ where: { id } });
    await cache.del(`product:${id}`);
    await this.imageService.deleteImages(deleted.images);
  }
}
