/**
 * Non-destructive image crops (phase F8). The uploaded image stays as it
 * is; each use stores a rectangle as fractions of the original image
 * (0..1), so the same crop fits every resolution of the file. Without a
 * crop an image shows centered (object-fit: cover), as before.
 *
 * Rendering is CSS only: `object-view-box` shows exactly the rectangle and
 * covers the box; browsers without it fall back to `object-position`,
 * which keeps the rectangle's position but not its zoom.
 */
import { isObject } from '../validate';

export interface ImageCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Uses of an image and their aspect ratios (width / height). `portrait`: the
 * upright character portrait in the middle of the paper doll; `note`: the
 * screenshot of a release note, cut before the upload; `party`: the band on
 * top of an adventuring party's card
 */
export const IMAGE_USE_ASPECTS = { banner: 8, card: 16 / 9, avatar: 1, portrait: 3 / 4, note: 16 / 10, party: 3 } as const;
export type ImageUse = keyof typeof IMAGE_USE_ASPECTS;

/** Uses of the campaign image (`campaigns.thumbnail_crops`) */
export const CAMPAIGN_IMAGE_USES = ['banner', 'card'] as const satisfies readonly ImageUse[];
export type CampaignImageUse = (typeof CAMPAIGN_IMAGE_USES)[number];

export type ImageCrops<U extends ImageUse = ImageUse> = Partial<Record<U, ImageCrop>>;

/** Smallest crop side, so an image cannot be zoomed into a few pixels */
export const MIN_CROP_SIDE = 0.1;

const round = (value: number) => Math.round(value * 10_000) / 10_000;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const isFraction = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

/** A crop from untrusted data; null when it is not a rectangle inside the image */
export function parseImageCrop(value: unknown): ImageCrop | null {
  if (!isObject(value)) return null;
  const record = value;
  const keys = Object.keys(record);
  if (keys.length !== 4 || !['x', 'y', 'width', 'height'].every((key) => keys.includes(key))) return null;
  const { x, y, width, height } = record;
  if (!isFraction(x) || !isFraction(y) || !isFraction(width) || !isFraction(height)) return null;
  if (width <= 0 || height <= 0 || x + width > 1.0001 || y + height > 1.0001) return null;
  return { x, y, width, height };
}

/** The crops of the given uses; unknown uses and broken crops are dropped */
export function parseImageCrops<U extends ImageUse>(value: unknown, uses: readonly U[]): ImageCrops<U> {
  if (!isObject(value)) return {};
  const crops: ImageCrops<U> = {};
  for (const use of uses) {
    const crop = parseImageCrop(value[use]);
    if (crop) crops[use] = crop;
  }
  return crops;
}

/** Crops as a plain JSON object for database writes */
export function cropsToJson(crops: ImageCrops): Record<string, Record<string, number>> {
  return Object.fromEntries(Object.entries(crops).map(([use, crop]) => [use, { x: crop.x, y: crop.y, width: crop.width, height: crop.height }]));
}

/** The largest centered crop of `aspect` in an image of `imageAspect` (what object-fit: cover shows) */
export function defaultCrop(imageAspect: number, aspect: number): ImageCrop {
  const width = imageAspect > aspect ? aspect / imageAspect : 1;
  const height = imageAspect > aspect ? 1 : imageAspect / aspect;
  return { x: round((1 - width) / 2), y: round((1 - height) / 2), width: round(width), height: round(height) };
}

/** The crop kept inside the image, with its size unchanged where possible */
export function clampCrop(crop: ImageCrop): ImageCrop {
  const width = clamp(crop.width, 0.0001, 1);
  const height = clamp(crop.height, 0.0001, 1);
  return { x: round(clamp(crop.x, 0, 1 - width)), y: round(clamp(crop.y, 0, 1 - height)), width: round(width), height: round(height) };
}

/** The crop moved by fractions of the image */
export const moveCrop = (crop: ImageCrop, dx: number, dy: number): ImageCrop => clampCrop({ ...crop, x: crop.x + dx, y: crop.y + dy });

/**
 * The crop zoomed around its center: `factor` > 1 shows less of the image.
 * The aspect of the use is kept; the crop never grows past the image.
 */
export function zoomCrop(crop: ImageCrop, factor: number, imageAspect: number, aspect: number): ImageCrop {
  const largest = defaultCrop(imageAspect, aspect);
  const width = clamp(crop.width / factor, Math.min(largest.width, MIN_CROP_SIDE), largest.width);
  const height = (width * imageAspect) / aspect;
  const cx = crop.x + crop.width / 2;
  const cy = crop.y + crop.height / 2;
  return clampCrop({ x: cx - width / 2, y: cy - height / 2, width, height });
}

export type CropCorner = 'nw' | 'ne' | 'sw' | 'se';

/**
 * The crop resized by dragging one corner to `point` (fractions of the
 * image) while the opposite corner stays put. The aspect of the use is
 * kept: the axis the pointer moved further along decides the size. The
 * crop never leaves the image, never grows past the largest crop and
 * never shrinks below MIN_CROP_SIDE.
 */
export function resizeCrop(crop: ImageCrop, corner: CropCorner, point: { x: number; y: number }, imageAspect: number, aspect: number): ImageCrop {
  const east = corner === 'ne' || corner === 'se';
  const south = corner === 'sw' || corner === 'se';
  const anchorX = east ? crop.x : crop.x + crop.width;
  const anchorY = south ? crop.y : crop.y + crop.height;
  // Height of the crop for a width, both as fractions of the image
  const ratio = imageAspect / aspect;
  const largest = defaultCrop(imageAspect, aspect);
  const fromX = east ? point.x - anchorX : anchorX - point.x;
  const fromY = (south ? point.y - anchorY : anchorY - point.y) / ratio;
  const roomX = east ? 1 - anchorX : anchorX;
  const roomY = (south ? 1 - anchorY : anchorY) / ratio;
  const smallest = Math.min(largest.width, MIN_CROP_SIDE);
  const width = clamp(Math.max(fromX, fromY), smallest, Math.max(smallest, Math.min(largest.width, roomX, roomY)));
  const height = width * ratio;
  return clampCrop({ x: east ? anchorX : anchorX - width, y: south ? anchorY : anchorY - height, width, height });
}

/** How far the crop is zoomed in, 1 for the largest crop */
export const cropZoom = (crop: ImageCrop, imageAspect: number, aspect: number): number => defaultCrop(imageAspect, aspect).width / crop.width;

/** CSS for an <img> that fills its box (object-fit: cover) and shows the crop */
export function cropStyle(crop: ImageCrop | null | undefined): Record<string, string> | undefined {
  if (!crop) return undefined;
  const percent = (value: number) => `${round(value * 100)}%`;
  const position = (start: number, size: number) => (size < 1 ? percent(start / (1 - size)) : '50%');
  return {
    objectFit: 'cover',
    objectPosition: `${position(crop.x, crop.width)} ${position(crop.y, crop.height)}`,
    objectViewBox: `inset(${percent(crop.y)} ${percent(1 - crop.x - crop.width)} ${percent(1 - crop.y - crop.height)} ${percent(crop.x)})`,
  };
}

/** `cropStyle` as a style attribute for Astro components */
export function cropStyleAttribute(crop: ImageCrop | null | undefined): string | undefined {
  const style = cropStyle(crop);
  if (!style) return undefined;
  return Object.entries(style)
    .map(([key, value]) => `${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}: ${value}`)
    .join('; ');
}

/**
 * CSS for an <img> inside a box with exactly the use's aspect ratio
 * (overflow hidden): the image is scaled and moved so the crop fills the
 * box. Works in every browser, unlike `object-view-box`, and keeps the zoom.
 * Without a crop the image covers the box centered.
 */
export function cropFrameStyle(crop: ImageCrop | null | undefined): Record<string, string> {
  if (!crop) return { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover' };
  const percent = (value: number) => `${round(value * 100)}%`;
  return {
    position: 'absolute',
    left: percent(-crop.x / crop.width),
    top: percent(-crop.y / crop.height),
    width: percent(1 / crop.width),
    height: percent(1 / crop.height),
    maxWidth: 'none',
  };
}

/** `cropFrameStyle` as a style attribute for Astro components */
export function cropFrameStyleAttribute(crop: ImageCrop | null | undefined): string {
  return Object.entries(cropFrameStyle(crop))
    .map(([key, value]) => `${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}: ${value}`)
    .join('; ');
}
