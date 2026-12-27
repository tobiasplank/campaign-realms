/**
 * Text packed with deflate before it is sealed, where it would not fit
 * otherwise: map drawings (plan 20261224_plan_map_drawing.md, section 3),
 * the fog on maps (20261225_plan_map_fog.md) and long fights a DM role hands
 * over. The packed length says something about
 * the content, so what is packed is padded afterwards (`padding.ts`).
 */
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

export async function packText(text: string): Promise<Uint8Array> {
  const bytes = await through(new TextEncoder().encode(text), new CompressionStream('deflate-raw'));
  if (!bytes) throw new Error('packing');
  return bytes;
}

/** Null for broken bytes and as soon as the text grows beyond `max` bytes: deflate can blow up a thousandfold */
export async function unpackText(content: Uint8Array, max: number): Promise<string | null> {
  try {
    const bytes = await through(new Uint8Array(content), new DecompressionStream('deflate-raw'), max);
    return bytes && new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
