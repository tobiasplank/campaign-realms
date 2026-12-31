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

type Size = { width: number; height: number };

/** The small file of a campaign's cover, for phones and cards */
export const SMALL_COVER: Size = { width: 1280, height: 720 };
/** Bounds of the large one, for wide windows; the next is tried while the file is too large to upload */
export const COVER_SIZES: readonly Size[] = [{ width: 2560, height: 1920 }, { width: 1920, height: 1440 }, { width: 1600, height: 1200 }, SMALL_COVER];
/** What the bucket and the upload route take per file */
export const COVER_BYTES_MAX = 1024 * 1024;
const COVER_QUALITY = 0.82;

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

/** The sizes a cover may get, from the largest on; each once, never larger than the picture */
export function coverSteps(width: number, height: number): Size[] {
  const sizes = COVER_SIZES.map((bound) => calculateTargetDimensions(width, height, bound.width, bound.height));
  return sizes.filter((size, index) => index === 0 || size.width < sizes[index - 1].width || size.height < sizes[index - 1].height);
}

/** The largest of the sizes whose file can be uploaded, otherwise the smallest */
export async function fitCover(steps: readonly Size[], draw: (size: Size) => Promise<Blob>): Promise<{ blob: Blob; size: Size }> {
  for (const size of steps.slice(0, -1)) {
    const blob = await draw(size);
    if (blob.size <= COVER_BYTES_MAX) return { blob, size };
  }
  const size = steps[steps.length - 1];
  return { blob: await draw(size), size };
}

/** The files of a campaign's cover (coverFiles.ts); `small` is missing where the picture itself is no larger */
export async function compressCover(file: File): Promise<{ full: File; small: File | null }> {
  if (!isImageFile(file)) {
    throw new Error('Provided file is not a supported image format.');
  }
  const { sourceImage, originalWidth, originalHeight } = await loadSourceImage(file);
  const draw = (size: Size) => renderCanvasToBlob(sourceImage, size.width, size.height, COVER_QUALITY);
  const steps = coverSteps(originalWidth, originalHeight);
  const { blob, size } = await fitCover(steps, draw);
  const smallest = steps[steps.length - 1];
  const asFile = (data: Blob) => new File([data], `cover.${data.type === 'image/webp' ? 'webp' : 'jpg'}`, { type: data.type });
  return { full: asFile(blob), small: size === smallest ? null : asFile(await draw(smallest)) };
}
