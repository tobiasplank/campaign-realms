import { describe, expect, it } from 'vitest';
import { clampCrop, cropFrameStyle, resizeCrop, cropStyle, cropStyleAttribute, cropsToJson, cropZoom, defaultCrop, moveCrop, parseImageCrop, parseImageCrops, zoomCrop } from '../crop';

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

describe('cropFrameStyle', () => {
  it('scales and moves the image so the crop fills the box', () => {
    expect(cropFrameStyle({ x: 0.25, y: 0.1, width: 0.5, height: 0.4 })).toEqual({
      position: 'absolute',
      left: '-50%',
      top: '-25%',
      width: '200%',
      height: '250%',
      maxWidth: 'none',
    });
  });

  it('covers the box without a crop', () => {
    expect(cropFrameStyle(null)).toMatchObject({ objectFit: 'cover', width: '100%', height: '100%' });
  });
});

describe('resizeCrop', () => {
  // Square image, 2:1 use: the height is half the width
  const crop = { x: 0.2, y: 0.2, width: 0.4, height: 0.2 };

  it('keeps the opposite corner and the aspect', () => {
    const next = resizeCrop(crop, 'se', { x: 0.8, y: 0.3 }, 1, 2);
    expect(next).toEqual({ x: 0.2, y: 0.2, width: 0.6, height: 0.3 });
    const nw = resizeCrop(crop, 'nw', { x: 0.4, y: 0.35 }, 1, 2);
    expect(nw.x + nw.width).toBeCloseTo(0.6);
    expect(nw.y + nw.height).toBeCloseTo(0.4);
    expect(nw.height).toBeCloseTo(nw.width / 2);
  });

  it('follows the axis the pointer moved further along', () => {
    expect(resizeCrop(crop, 'se', { x: 0.5, y: 0.6 }, 1, 2)).toEqual({ x: 0.2, y: 0.2, width: 0.8, height: 0.4 });
  });

  it('stays inside the image and above the minimum size', () => {
    const big = resizeCrop(crop, 'se', { x: 2, y: 2 }, 1, 2);
    expect(big.x + big.width).toBeLessThanOrEqual(1);
    expect(big.width).toBeCloseTo(0.8);
    const small = resizeCrop(crop, 'se', { x: 0, y: 0 }, 1, 2);
    expect(small.width).toBeCloseTo(0.1);
    expect(small.x).toBe(0.2);
  });
});
