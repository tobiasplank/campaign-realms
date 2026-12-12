import { describe, expect, it } from 'vitest';
import { clampCrop, cropStyle, cropStyleAttribute, cropsToJson, cropZoom, defaultCrop, moveCrop, parseImageCrop, parseImageCrops, zoomCrop } from '../crop';

describe('image crops', () => {
  it('parses only rectangles inside the image', () => {
    expect(parseImageCrop({ x: 0, y: 0.25, width: 1, height: 0.5 })).toEqual({ x: 0, y: 0.25, width: 1, height: 0.5 });
    expect(parseImageCrop({ x: 0.6, y: 0, width: 0.5, height: 1 })).toBeNull();
    expect(parseImageCrop({ x: 0, y: 0, width: 0, height: 1 })).toBeNull();
    expect(parseImageCrop({ x: 0, y: 0, width: 1, height: 1, z: 1 })).toBeNull();
    expect(parseImageCrop({ x: '0', y: 0, width: 1, height: 1 })).toBeNull();
    expect(parseImageCrop(null)).toBeNull();
    expect(parseImageCrops({ banner: { x: 0, y: 0, width: 1, height: 0.5 }, card: 'x', avatar: { x: 0, y: 0, width: 1, height: 1 } }, ['banner', 'card'])).toEqual({
      banner: { x: 0, y: 0, width: 1, height: 0.5 },
    });
  });

  it('starts with the centered crop that object-fit: cover shows', () => {
    // A 16:9 image as a square avatar and as a 21:9 banner
    expect(defaultCrop(16 / 9, 1)).toEqual({ x: 0.2188, y: 0, width: 0.5625, height: 1 });
    const banner = defaultCrop(16 / 9, 21 / 9);
    expect(banner.width).toBe(1);
    expect(banner.height).toBeCloseTo(16 / 21, 3);
  });

  it('zooms around the center, keeps the aspect and stays inside the image', () => {
    const start = defaultCrop(1, 16 / 9);
    const zoomed = zoomCrop(start, 2, 1, 16 / 9);
    expect(zoomed.width).toBeCloseTo(0.5, 4);
    expect(zoomed.height).toBeCloseTo(0.5 / (16 / 9), 3);
    expect(cropZoom(zoomed, 1, 16 / 9)).toBeCloseTo(2, 3);
    // Never larger than the image, never smaller than the minimum
    expect(zoomCrop(start, 0.1, 1, 16 / 9)).toEqual(start);
    expect(zoomCrop(start, 100, 1, 16 / 9).width).toBeCloseTo(0.1, 4);
    const moved = moveCrop(zoomed, 1, 1);
    expect(moved.x + moved.width).toBeCloseTo(1, 4);
    expect(moved.y + moved.height).toBeCloseTo(1, 4);
    expect(clampCrop({ x: -0.2, y: 0.9, width: 0.5, height: 0.5 })).toEqual({ x: 0, y: 0.5, width: 0.5, height: 0.5 });
  });

  it('renders as object-view-box with an object-position fallback', () => {
    expect(cropStyle(null)).toBeUndefined();
    expect(cropStyle({ x: 0.25, y: 0, width: 0.5, height: 1 })).toEqual({
      objectFit: 'cover',
      objectPosition: '50% 50%',
      objectViewBox: 'inset(0% 25% 0% 25%)',
    });
    expect(cropStyle({ x: 0, y: 0.1, width: 1, height: 0.6 })?.objectPosition).toBe('50% 25%');
    expect(cropStyleAttribute({ x: 0.5, y: 0, width: 0.5, height: 1 })).toBe('object-fit: cover; object-position: 100% 50%; object-view-box: inset(0% 0% 0% 50%)');
    expect(cropsToJson({ card: { x: 0, y: 0, width: 1, height: 1 } })).toEqual({ card: { x: 0, y: 0, width: 1, height: 1 } });
  });
});
