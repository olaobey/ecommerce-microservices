import { Router } from 'express';
import { createCategory, getCategories, getCategoryById, createCategorySchema } from '../controllers/category.controller';
import { validate } from '../middleware/validate';

import { protect } from '../middleware/auth.middleware';

const router = Router();

router.post('/', protect, validate(createCategorySchema), createCategory);
router.get('/', getCategories);
router.get('/:id', getCategoryById);

export default router;
