/**
 * Client-Side Image Compression Engine for CampaignRealms
 * Converts user uploads (PNG, JPEG, etc.) to modern WebP format
 * using Browser Canvas / OffscreenCanvas API before upload.
 */
import type { ImageCrop } from './crop';
import { encodePicture } from './encode';

export interface CompressionOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
}

export interface CompressedImageResult {
  blob: Blob;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  originalSize: number;
  compressedSize: number;
  compressionRatio: number;
}

export interface DualVariantResult {
  full: CompressedImageResult;
  thumbnail: CompressedImageResult;
}

/** Standard preset for campaign hero thumbnails (16:9, max 1280x720, quality 0.82) */
export const CAMPAIGN_THUMBNAIL_PRESET: CompressionOptions = {
  maxWidth: 1280,
  maxHeight: 720,
  quality: 0.82,
};

/** Standard preset for character avatars and player tokens (1:1 square, max 512x512, quality 0.82) */
export const CHARACTER_AVATAR_PRESET: CompressionOptions = {
  maxWidth: 512,
  maxHeight: 512,
  quality: 0.82,
};

/** High-resolution preset for battlemaps, dungeon maps and world maps (max 2560x1440, quality 0.82) */
export const MAP_HIGH_RES_PRESET: CompressionOptions = {
  maxWidth: 2560,
  maxHeight: 1440,
  quality: 0.82,
};

/** Lightweight preview preset for quick list items and grid thumbnails (16:9, max 400x225, quality 0.80) */
export const PREVIEW_THUMBNAIL_PRESET: CompressionOptions = {
  maxWidth: 400,
  maxHeight: 225,
  quality: 0.80,
};

/**
 * Validates whether the given file has an image MIME type.
 */
export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
}


/**
 * Calculates aspect-ratio preserving dimensions without upscaling.
 */
export function calculateTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { width: Math.max(1, maxWidth), height: Math.max(1, maxHeight) };
  }
  if (srcWidth <= maxWidth && srcHeight <= maxHeight) {
    return { width: srcWidth, height: srcHeight };
  }
  const ratio = Math.min(maxWidth / srcWidth, maxHeight / srcHeight);
  return {
    width: Math.max(1, Math.round(srcWidth * ratio)),
    height: Math.max(1, Math.round(srcHeight * ratio)),
  };
}

/**
 * Internal helper to render an image onto canvas and encode as Blob.
 */
async function renderCanvasToBlob(
  sourceImage: CanvasImageSource,
  width: number,
  height: number,
  quality: number,
  /** Part of the source to draw (default: all of it) */
  source?: { x: number; y: number; width: number; height: number }
): Promise<Blob> {
  const draw = (ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D) =>
    source
      ? ctx.drawImage(sourceImage, source.x, source.y, source.width, source.height, 0, 0, width, height)
      : ctx.drawImage(sourceImage, 0, 0, width, height);

  // OffscreenCanvas preferred for non-blocking rendering
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const offscreen = new OffscreenCanvas(width, height);
      const ctx = offscreen.getContext('2d');
      if (ctx) {
        draw(ctx);
        return await encodePicture(offscreen, quality);
      }
    } catch {
      // Refused, fall through to the DOM canvas
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('DOM Canvas 2D context unavailable.');
  draw(ctx);
  return encodePicture(canvas, quality);
}

/**
 * Loads a source image into a CanvasImageSource, automatically applying EXIF orientation.
 */
async function loadSourceImage(file: File): Promise<{ sourceImage: CanvasImageSource; originalWidth: number; originalHeight: number }> {
  if (typeof createImageBitmap !== 'undefined') {
    try {
      // Auto-correct EXIF orientation via createImageBitmap options
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { sourceImage: bitmap, originalWidth: bitmap.width, originalHeight: bitmap.height };
    } catch {
      // Fallback without options if unsupported
      try {
        const bitmap = await createImageBitmap(file);
        return { sourceImage: bitmap, originalWidth: bitmap.width, originalHeight: bitmap.height };
      } catch {
        // Fall through to Image tag
      }
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ sourceImage: img, originalWidth: img.naturalWidth, originalHeight: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to load image in browser element.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Compresses and resizes an image file to WebP in the browser.
 */
export async function compressImageToWebP(
  file: File,
  options: CompressionOptions = {}
): Promise<CompressedImageResult> {
  if (!isImageFile(file)) {
    throw new Error('Provided file is not a supported image format.');
  }

  const {
    maxWidth = 1280,
    maxHeight = 720,
    quality = 0.82,
  } = options;

  const { sourceImage, originalWidth, originalHeight } = await loadSourceImage(file);
  const { width, height } = calculateTargetDimensions(originalWidth, originalHeight, maxWidth, maxHeight);

  const blob = await renderCanvasToBlob(sourceImage, width, height, quality);

  // Derive new filename with .webp or .jpg extension
  const extension = blob.type === 'image/webp' ? '.webp' : '.jpg';
  const newName = file.name.replace(/\.[^.]+$/, '') + extension;
  const compressedFile = new File([blob], newName, {
    type: blob.type,
    lastModified: Date.now(),
  });

  const previewUrl = URL.createObjectURL(blob);
  const originalSize = file.size;
  const compressedSize = blob.size;
  const compressionRatio = originalSize > 0 ? Math.round((1 - compressedSize / originalSize) * 100) : 0;

  return {
    blob,
    file: compressedFile,
    previewUrl,
    width,
    height,
    originalSize,
    compressedSize,
    compressionRatio,
  };
}

/**
 * Cuts the largest centered square out of an image and scales it to
 * `size` x `size` (profile pictures, shown round).
 */
export async function compressSquareToWebP(file: File, size: number, quality = 0.82): Promise<File> {
  if (!isImageFile(file)) {
    throw new Error('Provided file is not a supported image format.');
  }
  const { sourceImage, originalWidth, originalHeight } = await loadSourceImage(file);
  const side = Math.min(originalWidth, originalHeight);
  const target = Math.min(size, side);
  const blob = await renderCanvasToBlob(sourceImage, target, target, quality, {
    x: Math.round((originalWidth - side) / 2),
    y: Math.round((originalHeight - side) / 2),
    width: side,
    height: side,
  });
  const extension = blob.type === 'image/webp' ? '.webp' : '.jpg';
  return new File([blob], `avatar${extension}`, { type: blob.type, lastModified: Date.now() });
}

/** Cuts `crop` out of an image and scales it down to `maxWidth` (screenshots of release notes) */
export async function compressCropToWebP(file: File, crop: ImageCrop, maxWidth: number, quality = 0.85): Promise<File> {
  if (!isImageFile(file)) {
    throw new Error('Provided file is not a supported image format.');
  }
  const { sourceImage, originalWidth, originalHeight } = await loadSourceImage(file);
  const source = { x: crop.x * originalWidth, y: crop.y * originalHeight, width: crop.width * originalWidth, height: crop.height * originalHeight };
  const { width, height } = calculateTargetDimensions(Math.round(source.width), Math.round(source.height), maxWidth, maxWidth);
  const blob = await renderCanvasToBlob(sourceImage, width, height, quality, source);
  return new File([blob], `crop.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`, { type: blob.type, lastModified: Date.now() });
}

/**
 * Generates dual WebP image variants (Full HD / target dimension + lightweight thumbnail)
 * as specified in Planning 004 pipeline architecture.
 */
export async function compressWithDualVariants(
  file: File,
  mainOptions: CompressionOptions = CAMPAIGN_THUMBNAIL_PRESET,
  thumbnailOptions: CompressionOptions = PREVIEW_THUMBNAIL_PRESET
): Promise<DualVariantResult> {
  if (!isImageFile(file)) {
    throw new Error('Provided file is not a supported image format.');
  }

  const { sourceImage, originalWidth, originalHeight } = await loadSourceImage(file);

  // 1. Full variant
  const fullDim = calculateTargetDimensions(
    originalWidth,
    originalHeight,
    mainOptions.maxWidth ?? 1280,
    mainOptions.maxHeight ?? 720
  );
  const fullBlob = await renderCanvasToBlob(
    sourceImage,
    fullDim.width,
    fullDim.height,
    mainOptions.quality ?? 0.82
  );
  const fullExt = fullBlob.type === 'image/webp' ? '.webp' : '.jpg';
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const fullFile = new File([fullBlob], `${baseName}${fullExt}`, {
    type: fullBlob.type,
    lastModified: Date.now(),
  });
  const fullResult: CompressedImageResult = {
    blob: fullBlob,
    file: fullFile,
    previewUrl: URL.createObjectURL(fullBlob),
    width: fullDim.width,
    height: fullDim.height,
    originalSize: file.size,
    compressedSize: fullBlob.size,
    compressionRatio: file.size > 0 ? Math.round((1 - fullBlob.size / file.size) * 100) : 0,
  };

  // 2. Thumbnail variant
  const thumbDim = calculateTargetDimensions(
    originalWidth,
    originalHeight,
    thumbnailOptions.maxWidth ?? 400,
    thumbnailOptions.maxHeight ?? 225
  );
  const thumbBlob = await renderCanvasToBlob(
    sourceImage,
    thumbDim.width,
    thumbDim.height,
    thumbnailOptions.quality ?? 0.80
  );
  const thumbExt = thumbBlob.type === 'image/webp' ? '.webp' : '.jpg';
  const thumbFile = new File([thumbBlob], `${baseName}-thumb${thumbExt}`, {
    type: thumbBlob.type,
    lastModified: Date.now(),
  });
  const thumbResult: CompressedImageResult = {
    blob: thumbBlob,
    file: thumbFile,
    previewUrl: URL.createObjectURL(thumbBlob),
    width: thumbDim.width,
    height: thumbDim.height,
    originalSize: file.size,
    compressedSize: thumbBlob.size,
    compressionRatio: file.size > 0 ? Math.round((1 - thumbBlob.size / file.size) * 100) : 0,
  };

  return {
    full: fullResult,
    thumbnail: thumbResult,
  };
}
