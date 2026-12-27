import { describe, expect, it } from 'vitest';
import { LOCK_BYTES } from '../../tileKeys';
import { parseMadeFiles, parseMakeInput } from '../makeWire';

const key = () => new Uint8Array(32);
const tile = { level: 0, x: 3, y: 4 };
const input = () => ({
  mask: { size: { width: 1024, height: 512 }, columns: 128 },
  shown: new Uint8Array(128 * 64),
  shift: { x: 1, y: 2 },
  mapKey: key(),
  viewKey: key(),
  make: [{ tile, state: 'open' }],
  keep: [tile],
  ofMap: [{ tile, bytes: new Uint8Array(3) }],
  ofView: [{ tile, bytes: new Uint8Array(3), key: key() }],
});

describe('what page and worker tell each other', () => {
  it('takes a whole order', () => {
    expect(parseMakeInput(input())).toEqual(input());
  });

  it('refuses unknown keys, wrong keys and tiles without numbers', () => {
    const wrong = [
      { ...input(), more: 1 },
      { ...input(), mapKey: new Uint8Array(16) },
      { ...input(), shown: [1, 0] },
      { ...input(), shift: { x: -1, y: 0 } },
      { ...input(), make: [{ tile, state: 'closed' }] },
      { ...input(), keep: [{ ...tile, x: 0.5 }] },
      { ...input(), ofView: [{ tile, bytes: new Uint8Array(3) }] },
      null,
    ];
    for (const value of wrong) expect(parseMakeInput(value)).toBeNull();
  });

  it('takes made files only with tiles that can hold something', () => {
    const file = (length: number) => [{ tiles: [{ ...tile, length }], bytes: new Uint8Array(length) }];
    expect(parseMadeFiles(file(LOCK_BYTES + 1))).toEqual(file(LOCK_BYTES + 1));
    expect(parseMadeFiles(file(LOCK_BYTES))).toBeNull();
    expect(parseMadeFiles([{ tiles: [], bytes: 'x' }])).toBeNull();
    expect(parseMadeFiles({})).toBeNull();
  });
});
