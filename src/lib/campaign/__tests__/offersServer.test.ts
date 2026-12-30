import { describe, expect, it } from 'vitest';
import { tradesToAnswer, type TradeRow } from '../offersServer';

const own = new Map([['bram', 'BRAM000001']]);
const trade = (patch: Partial<TradeRow>): TradeRow => ({ id: 't', distribution_id: 'd', from_character_id: 'tilda', to_character_id: 'bram', changed_by_side: 'from', from_confirmed: false, to_confirmed: false, ...patch });
const waits = (patch: Partial<TradeRow>) => tradesToAnswer([trade(patch)], own);

describe('trades that wait for an own character', () => {
  it('lists one that was offered', () => {
    expect(waits({})).toEqual([{ id: 't', kind: 'trade', state: 'd', characterId: 'bram', publicId: 'BRAM000001', partnerId: 'tilda', own: false }]);
  });
  it('leaves out one the other side has to answer', () => {
    expect(waits({ changed_by_side: 'to' })).toEqual([]);
    expect(waits({ to_confirmed: true })).toEqual([]);
  });
  it('comes back once the other side confirmed', () => {
    expect(waits({ changed_by_side: 'to', from_confirmed: true })).toHaveLength(1);
  });
  it('knows a trade the member opened', () => {
    expect(waits({ from_character_id: 'bram', to_character_id: 'tilda', changed_by_side: 'to' })).toMatchObject([{ partnerId: 'tilda', own: true }]);
  });
  it('leaves out trades of others', () => {
    expect(waits({ to_character_id: 'ole' })).toEqual([]);
  });
});
