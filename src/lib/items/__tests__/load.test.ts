import { describe, expect, it } from 'vitest';
import { itemLength, itemWeight, liquidOf } from '../load';

describe('item measures', () => {
  it('reads length and liquid from campaign item data before the SRD tables', () => {
    const vessel = { ref: 'campaign:abc@1', data: { weight: 1, use: { category: 'container' as const, liquid: { capacity: 6 } } } };
    expect(liquidOf(vessel)).toEqual({ capacity: 6 });
    expect(itemWeight(vessel)).toBe(1);
    const cord = { ref: 'campaign:def@1', data: { weight: 2, use: { length: 30 } } };
    expect(itemLength(cord)).toBe(30);
    expect(liquidOf(cord)).toBeNull();
  });

  it('keeps the SRD tables for SRD items', () => {
    expect(itemLength({ ref: 'srd:item:rope', data: { weight: 5 } })).toBe(50);
    expect(liquidOf({ ref: 'srd:item:waterskin', data: { weight: 5 } })).toEqual({ capacity: 4, empty: 1 });
  });
});
