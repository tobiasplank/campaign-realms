/**
 * `packing.ts` for tests with a clock of their own (plan
 * 20261224_plan_map_drawing.md): the same bytes, but done before the next turn
 * of the event loop. The browser's streams work beside the test and take as
 * long as the computer is busy, so a test that waits some turns for them
 * fails now and then. Use: `vi.mock('.../crypto/packing', () => import('.../crypto/__tests__/packingInStep'))`.
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib';

export const packText = async (text: string): Promise<Uint8Array> => new Uint8Array(deflateRawSync(new TextEncoder().encode(text)));

export async function unpackText(content: Uint8Array, max: number): Promise<string | null> {
  try {
    const bytes = inflateRawSync(content);
    return bytes.length > max ? null : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Everything that waits for nothing but promises is done after one turn */
export const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
