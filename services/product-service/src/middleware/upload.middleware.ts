import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError } from '../utils/errors';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

const upload = multer({
  // Nothing is written to disk: files are streamed to Cloudinary from memory
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_TYPES.includes(file.mimetype)) cb(null, true);
    else cb(new AppError(400, 'Only JPEG, PNG, GIF and WebP images are allowed'));
  },
}).array('images', 5);

export const uploadImages = (req: Request, res: Response, next: NextFunction) => {
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return next(new AppError(400, err.message));
    return next(err);
  });
};
