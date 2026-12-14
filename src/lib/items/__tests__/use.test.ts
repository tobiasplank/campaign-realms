import { describe, expect, it } from 'vitest';
import { SRD_ITEM_USE } from '../use';

describe('light sources', () => {
  it('hangs lanterns on the belt, while lamps, torches and candles are only held', () => {
    expect(SRD_ITEM_USE['hooded-lantern'].slots).toEqual(['mainHand', 'offHand', 'belt']);
    expect(SRD_ITEM_USE['bullseye-lantern'].slots).toEqual(['mainHand', 'offHand', 'belt']);
    expect(SRD_ITEM_USE.lamp.slots).toEqual(['mainHand', 'offHand']);
    expect(SRD_ITEM_USE.torch.slots).toEqual(['mainHand', 'offHand']);
  });
});
