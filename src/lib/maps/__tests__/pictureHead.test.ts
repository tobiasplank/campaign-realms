/** Type and size of a chosen picture from its first bytes (plan 09, phase 2) */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { readPictureHead } from '../pictureHead';

const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: { r: 90, g: 120, b: 60, alpha: 0.5 } } });

describe('readPictureHead', () => {
  it('reads PNG, JPEG and every kind of WebP', async () => {
    const files = {
      'image/png': [await picture(301, 207).png().toBuffer()],
      'image/jpeg': [await picture(301, 207).jpeg().toBuffer(), await picture(301, 207).jpeg({ progressive: true }).withMetadata({ orientation: 1 }).toBuffer()],
      'image/webp': [await picture(301, 207).webp().toBuffer(), await picture(301, 207).webp({ lossless: true }).toBuffer(), await picture(301, 207).removeAlpha().webp().toBuffer()],
    };
    for (const [type, buffers] of Object.entries(files)) {
      for (const buffer of buffers) expect(readPictureHead(new Uint8Array(buffer))).toEqual({ type, width: 301, height: 207 });
    }
  });

  it('finds the size behind long blocks a program put first', async () => {
    const jpeg = await picture(40, 30).jpeg().toBuffer();
    const block = new Uint8Array(65_000);
    block.set([0xff, 0xe2, (block.length - 2) >> 8, (block.length - 2) & 0xff]);
    expect(readPictureHead(new Uint8Array(Buffer.concat([jpeg.subarray(0, 2), block, block, jpeg.subarray(2)])))).toEqual({ type: 'image/jpeg', width: 40, height: 30 });
  });

  it('refuses other files and cut off ones', async () => {
    const png = new Uint8Array(await picture(40, 30).png().toBuffer());
    const jpeg = new Uint8Array(await picture(40, 30).jpeg().toBuffer());
    for (const bytes of [new Uint8Array(), new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), new TextEncoder().encode('GIF89a..............................'), png.slice(0, 20), jpeg.slice(0, 12), new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0])]) {
      expect(readPictureHead(bytes)).toBeNull();
    }
  });
});
