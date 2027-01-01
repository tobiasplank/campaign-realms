/** The stand-in for tests packs and reads like the real one, in both directions */
import { expect, it } from 'vitest';
import * as real from '../packing';
import * as inStep from './packingInStep';

const TEXT = JSON.stringify(Array.from({ length: 400 }, (_, n) => ({ n, name: `Käsefass ${n % 7}` })));
const size = new TextEncoder().encode(TEXT).length;

it.each([
  [real, inStep],
  [inStep, real],
])('reads what the other one packed, and refuses the same', async (one, other) => {
  const packed = await one.packText(TEXT);
  expect(await other.unpackText(packed, size)).toBe(TEXT);
  expect(await other.unpackText(packed, size - 1)).toBeNull();
  expect(await other.unpackText(new Uint8Array([255, 1, 2]), size)).toBeNull();
  expect(await other.unpackText(await one.packText(''), 0)).toBe('');
});

it('is done within one turn', async () => {
  let read: string | null = null;
  void inStep.packText(TEXT).then(async (packed) => void (read = await inStep.unpackText(packed, size)));
  await inStep.turn();
  expect(read).toBe(TEXT);
});
