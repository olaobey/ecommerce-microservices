import prisma from '../utils/prisma';

export class CategoryService {
  async createCategory(data: { name: string; description?: string }) {
    return prisma.category.create({ data });
  }

  async getCategories() {
    return prisma.category.findMany();
  }

  async getCategoryById(id: string) {
    return prisma.category.findUnique({ where: { id } });
  }
}
