/**
 * Packing before sealing (plans 20261224_plan_map_drawing.md and
 * 20261225_plan_map_fog.md): positions and masks repeat a lot, and what is
 * sealed has a fixed largest size.
 */

/** Null when more than `max` bytes come out: deflate can blow up a thousandfold */
async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, max = Infinity): Promise<Uint8Array | null> {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}

export async function deflatedText(text: string): Promise<Uint8Array> {
  const bytes = await through(new TextEncoder().encode(text), new CompressionStream('deflate-raw'));
  if (!bytes) throw new Error('nothing packed');
  return bytes;
}

/** The JSON in packed bytes, or null when they are broken or hold more than `max` bytes */
export async function inflatedJson(packed: Uint8Array, max: number): Promise<{ value: unknown } | null> {
  try {
    const bytes = await through(new Uint8Array(packed), new DecompressionStream('deflate-raw'), max);
    return bytes && { value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
  } catch {
    return null;
  }
}
