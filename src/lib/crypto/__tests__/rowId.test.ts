/** Ids only DM roles can compute (plan 09) */
import { describe, expect, it } from 'vitest';
import { isUuid } from '../../validate';
import { uuidV7 } from '../campaignContent';
import { isKeyedRowId, keyedRowId } from '../rowId';

const [key, other] = [1, 2].map((seed) => new Uint8Array(32).fill(seed));

describe('keyedRowId', () => {
  it('is the same every time, and another for every use, campaign, thing and DM key', async () => {
    const own = await keyedRowId('maps', 'c', 'm', key);
    expect(isUuid(own)).toBe(true);
    expect(await keyedRowId('maps', 'C', 'M', key)).toBe(own);
    const others = await Promise.all([keyedRowId('links', 'c', 'm', key), keyedRowId('maps', 'd', 'm', key), keyedRowId('maps', 'c', 'n', key), keyedRowId('maps', 'c', 'm', other)]);
    expect(new Set([own, ...others]).size).toBe(5);
    expect([own, ...others].every(isKeyedRowId)).toBe(true);
    expect([uuidV7(), crypto.randomUUID()].some(isKeyedRowId)).toBe(false);
  });
});
