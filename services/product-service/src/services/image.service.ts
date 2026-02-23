import { v2 as cloudinary } from 'cloudinary';
import { unlink } from 'fs/promises';

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export class ImageService {
  /**
   * Upload an image to Cloudinary
   * @param file - The file object from Multer
   * @returns The URL of the uploaded image
   */
  async uploadImage(file: Express.Multer.File): Promise<string> {
    try {
      // Upload to Cloudinary
      const result = await cloudinary.uploader.upload(file.path, {
        folder: 'products',
        resource_type: 'auto',
        format: 'webp', // Force WebP format
      });

      // Delete local file after upload
      await unlink(file.path);

      return result.secure_url;
    } catch (error) {
      // Ensure file is deleted even if upload fails
      try {
        await unlink(file.path);
      } catch (e) {
        // Ignore unlink error
      }
      throw new Error('Image upload failed');
    }
  }

  /**
   * Upload multiple images
   */
  async uploadImages(files: Express.Multer.File[]): Promise<string[]> {
    const uploadPromises = files.map((file) => this.uploadImage(file));
    return Promise.all(uploadPromises);
  }

  /**
   * Delete an image from Cloudinary
   */
  async deleteImage(imageUrl: string): Promise<void> {
    try {
      const publicId = this.extractPublicId(imageUrl);
      if (publicId) {
        await cloudinary.uploader.destroy(publicId);
      }
    } catch (error) {
      console.error('Failed to delete image from Cloudinary:', error);
      // We don't throw here to avoid blocking main operations if cleanup fails
    }
  }

  /**
   * Extract public ID from Cloudinary URL
   */
  private extractPublicId(url: string): string | null {
    try {
      // Example: https://res.cloudinary.com/demo/image/upload/v1234567890/products/sample.webp
      const parts = url.split('/');
      const filenameWithExtension = parts[parts.length - 1];
      const folder = parts[parts.length - 2]; 
      const filename = filenameWithExtension.split('.')[0];
      
      // If the folder is 'products' (or whatever we configured), include it
      // Cloudinary structure can vary, but based on our upload:
      if (folder === 'products') {
        return `${folder}/${filename}`;
      }
      return filename;
    } catch (error) {
      return null;
    }
  }
}
