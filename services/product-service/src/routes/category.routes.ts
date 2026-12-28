import { Router } from 'express';
import { createCategory, getCategories, getCategoryById } from '../controllers/category.controller';
import { protect, restrictTo } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate';
import { createCategorySchema } from '../schemas/category.schema';
import { asyncHandler } from '../utils/async-handler';

const router = Router();

router.post('/', protect, restrictTo('ADMIN'), validate(createCategorySchema), asyncHandler(createCategory));
router.get('/', asyncHandler(getCategories));
router.get('/:id', asyncHandler(getCategoryById));

export default router;
