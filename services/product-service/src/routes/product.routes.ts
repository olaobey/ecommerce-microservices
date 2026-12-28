import { RequestHandler, Router } from 'express';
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
import { createProductSchema, listProductsSchema, updateProductSchema } from '../schemas/product.schema';
import { asyncHandler } from '../utils/async-handler';

const router = Router();
const adminOnly = [protect, restrictTo('ADMIN')];

/** The list is public, except when it asks for inactive products. */
const adminForInactive: RequestHandler = (req, res, next) => {
  if (!req.query.includeInactive) return next();
  return protect(req, res, (err) => (err ? next(err) : restrictTo('ADMIN')(req, res, next)));
};

router.get('/', validate(listProductsSchema), adminForInactive, asyncHandler(getProducts));
router.get('/:id', asyncHandler(getProduct));
router.post('/', adminOnly, uploadImages, validate(createProductSchema), asyncHandler(createProduct));
router.put('/:id', adminOnly, uploadImages, validate(updateProductSchema), asyncHandler(updateProduct));
router.delete('/:id', adminOnly, asyncHandler(deleteProduct));

export default router;
