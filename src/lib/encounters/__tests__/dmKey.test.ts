/** A DM role whose browser has no copy of the DM key yet neither rolls in secret nor is offered it. */
import { describe, expect, it } from 'vitest';
import { holdsDmKey } from '../client';

const key = { key: new Uint8Array(32), version: 1 };

describe('holdsDmKey', () => {
  it('tells a missing key from one that is there', () => {
    expect(holdsDmKey({ keys: { campaign: key, dm: key } })).toBe(true);
    expect(holdsDmKey({ keys: { campaign: key } })).toBe(false);
    expect(holdsDmKey({ keys: { campaign: key, dm: undefined } })).toBe(false);
  });
});
