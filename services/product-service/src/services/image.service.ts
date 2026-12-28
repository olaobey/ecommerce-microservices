import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

const isConfigured = Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

export class ImageService {
  private uploadImage(file: Express.Multer.File): Promise<string> {
    return new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream({ folder: 'products', resource_type: 'image', format: 'webp' }, (err, result) => {
          if (err || !result) {
            logger.error({ err }, 'image upload failed');
            return reject(new AppError(502, 'Image upload failed'));
          }
          return resolve(result.secure_url);
        })
        .end(file.buffer);
    });
  }

  /** Uploads all images, or none: if one fails, the others are removed again. */
  async uploadImages(files: Express.Multer.File[]): Promise<string[]> {
    if (files.length === 0) return [];
    if (!isConfigured) throw new AppError(503, 'Image uploads are not configured');

    const results = await Promise.allSettled(files.map((file) => this.uploadImage(file)));
    const urls = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) {
      await this.deleteImages(urls);
      throw failed.reason;
    }
    return urls;
  }

  /** Best effort: a leftover image must not fail the request. */
  async deleteImages(urls: string[]): Promise<void> {
    if (!isConfigured) return;
    await Promise.all(
      urls.map(async (url) => {
        // Only images this service uploaded, e.g. .../products/sample.webp
        const publicId = /\/(products\/[^/.]+)\.[a-z]+$/.exec(url)?.[1];
        if (!publicId) return;
        try {
          await cloudinary.uploader.destroy(publicId);
        } catch (err) {
          logger.warn({ err, publicId }, 'image deletion failed');
        }
      }),
    );
  }
}
