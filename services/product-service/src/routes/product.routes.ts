import { Router } from 'express';
import {
  createProduct,
  deleteProduct,
  getProduct,
  getProducts,
  updateProduct,
} from '../controllers/product.controller';
import { protect, restrictTo } from '../middleware/auth.middleware';
import { uploadImages } from '../middleware/upload.middleware';
import { validate } from '../middleware/validate';
import { createProductSchema, updateProductSchema } from '../schemas/product.schema';
import { asyncHandler } from '../utils/async-handler';

const router = Router();
const adminOnly = [protect, restrictTo('ADMIN')];

router.get('/', asyncHandler(getProducts));
router.get('/:id', asyncHandler(getProduct));
router.post('/', adminOnly, uploadImages, validate(createProductSchema), asyncHandler(createProduct));
router.put('/:id', adminOnly, uploadImages, validate(updateProductSchema), asyncHandler(updateProduct));
router.delete('/:id', adminOnly, asyncHandler(deleteProduct));

export default router;
