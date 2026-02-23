import { Router } from 'express';
import {
  createProduct,
  getProducts,
  getProduct,
  updateProduct,
  deleteProduct,
  createProductSchema,
  updateProductSchema,
} from '../controllers/product.controller';
import { validate } from '../middleware/validate';

import { upload } from '../middleware/upload.middleware';

import { protect } from '../middleware/auth.middleware';

const router = Router();

router.post('/', protect, upload.array('images', 5), validate(createProductSchema), createProduct);
router.get('/', getProducts);
router.get('/:id', getProduct);
router.put('/:id', protect, upload.array('images', 5), validate(updateProductSchema), updateProduct);
router.delete('/:id', protect, deleteProduct);

export default router;
