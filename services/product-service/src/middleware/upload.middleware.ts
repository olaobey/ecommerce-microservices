import multer from 'multer';
import path from 'path';
import { Request } from 'express';

// Multer config
const storage = multer.diskStorage({
  destination: function (_req: Request, _file: Express.Multer.File, cb: any) {
    cb(null, 'tmp/'); // Save temporarily; ensure this directory exists or use /tmp based on OS
  },
  filename: function (_req: Request, file: Express.Multer.File, cb: any) {
    cb(null, `${Date.now()}-${file.originalname}`);
  },
});

const fileFilter = (_req: Request, file: Express.Multer.File, cb: any) => {
  const allowedFileTypes = /jpeg|jpg|png|gif|webp/;
  const extname = allowedFileTypes.test(path.extname(file.originalname).toLowerCase());
  const mimetype = allowedFileTypes.test(file.mimetype);

  if (extname && mimetype) {
    return cb(null, true);
  } else {
    cb(new Error('Images only!'));
  }
};

export const upload = multer({
  storage: storage,
  limits: { fileSize: 1024 * 1024 * 5 }, // 5MB
  fileFilter: fileFilter,
});
