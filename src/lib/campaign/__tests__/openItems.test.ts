import { describe, expect, it } from 'vitest';
import { counted, lastVisited, unjudgedOf } from '../openItems';

describe('counted', () => {
  it('makes one item per campaign with its number and the newest time', () => {
    const rows = [
      { campaignId: 'a', at: '2026-12-28T10:00:00Z' },
      { campaignId: 'b', at: '2026-12-27T10:00:00Z' },
      { campaignId: 'a', at: '2026-12-29T10:00:00+02:00' },
      { campaignId: 'a', at: '2026-12-20T10:00:00Z' },
    ];
    expect(counted('party', rows)).toEqual([
      { kind: 'party', campaignId: 'a', count: 3, at: '2026-12-29T10:00:00+02:00' },
      { kind: 'party', campaignId: 'b', count: 1, at: '2026-12-27T10:00:00Z' },
    ]);
    expect(counted('item', [])).toEqual([]);
  });
});

describe('unjudgedOf', () => {
  it('keeps the sheets of each campaign together', () => {
    const sheet = (characterId: string) => ({ characterId, publicId: `p${characterId}`, at: '2026-12-28T10:00:00Z' });
    expect(unjudgedOf([{ campaignId: 'a', rules: 'x', ...sheet('1') }, { campaignId: 'b', rules: 'y', ...sheet('2') }, { campaignId: 'a', rules: 'x', ...sheet('3') }])).toEqual([
      { campaignId: 'a', rules: 'x', sheets: [sheet('1'), sheet('3')] },
      { campaignId: 'b', rules: 'y', sheets: [sheet('2')] },
    ]);
  });
});

describe('lastVisited', () => {
  const campaigns = [{ id: 'a' }, { id: 'b' }];
  it('takes the newest visit of a campaign the member still has', () => {
    const visits = [
      { campaign_id: 'a', seen_at: '2026-12-20T10:00:00Z' },
      { campaign_id: 'left', seen_at: '2026-12-29T10:00:00Z' },
      { campaign_id: 'b', seen_at: '2026-12-22T10:00:00Z' },
    ];
    expect(lastVisited(campaigns, visits)).toEqual({ id: 'b' });
    expect(lastVisited(campaigns, [visits[1]])).toBeNull();
    expect(lastVisited(campaigns, [])).toBeNull();
  });
});
