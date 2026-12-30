/**
 * Writes a canvas as a small picture (plan 20261229_plan_picture_albums.md).
 * Some browsers can't write WebP and answer with a PNG many times its size,
 * without an error, so the answer's type decides. Then an encoder of our own
 * writes the WebP; it loads only here. Every picture a member uploads passes
 * through `encodePicture`, map tiles too.
 */
type Canvas = HTMLCanvasElement | OffscreenCanvas;
type Encoder = (pixels: ImageData, options: { quality: number }) => Promise<ArrayBuffer>;

export interface EncodeTools {
  write: (canvas: Canvas, type: string, quality: number) => Promise<Blob | null>;
  encoder: () => Promise<Encoder>;
  /** This browser answered with something else before: it is not asked again */
  refused?: boolean;
}

/** Loads something once; after a failure the next call tries again */
export function loadedOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return () => {
    loading ??= load().catch((err: unknown) => {
      loading = null;
      throw err;
    });
    return loading;
  };
}

const TOOLS: EncodeTools = {
  write: (canvas, type, quality) => ('convertToBlob' in canvas ? canvas.convertToBlob({ type, quality }) : new Promise((resolve) => canvas.toBlob(resolve, type, quality))),
  encoder: loadedOnce(async () => {
    const { default: encode, init } = await import('@jsquash/webp/encode');
    // Started here: by itself it keeps a failed start until the page loads again
    await init();
    return encode;
  }),
};

const contextOf = (canvas: Canvas): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D => {
  const context = 'convertToBlob' in canvas ? canvas.getContext('2d') : canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  return context;
};

/** The picture as WebP; as JPEG only where neither the browser nor the encoder can write one. `quality` from 0 to 1 */
export async function encodePicture(canvas: Canvas, quality: number, tools: EncodeTools = TOOLS): Promise<Blob> {
  const { write, encoder } = tools;
  const own = tools.refused ? null : await write(canvas, 'image/webp', quality).catch(() => null);
  if (own?.type === 'image/webp') return own;
  if (own) tools.refused = true;
  const context = contextOf(canvas);
  try {
    const encode = await encoder();
    const bytes = await encode(context.getImageData(0, 0, canvas.width, canvas.height), { quality: Math.round(quality * 100) });
    return new Blob([bytes], { type: 'image/webp' });
  } catch (err) {
    console.error('[images] Writing WebP failed:', err instanceof Error ? err.name : 'unknown');
  }
  // JPEG knows no transparency: without a ground it would turn black
  context.globalCompositeOperation = 'destination-over';
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const jpeg = await write(canvas, 'image/jpeg', quality);
  if (jpeg?.type !== 'image/jpeg') throw new Error('encoding failed');
  return jpeg;
}
