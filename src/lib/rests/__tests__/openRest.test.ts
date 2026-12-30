import { describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { openRest } from '../openRest';
import type { StoredRestWithCharacters } from '../wire';

const plan = { v: 1, minutes: 60, from: { date: { year: 1, month: 0, day: 1 }, time: 0 } };
vi.mock('../seal', () => ({ openRestPart: async () => plan }));

describe('an opened rest', () => {
  it('keeps everyone in their place, whoever changed last', async () => {
    const entry = (characterId: string) => ({ characterId, place: 'ready', gains: null, takenAt: null });
    const stored = (ids: string[]) => ({ id: 'r', createdBy: null, revision: 1, terms: 1, startedAt: null, plan: {}, characters: ids.map(entry) }) as unknown as StoredRestWithCharacters;
    const order = async (ids: string[]) => (await openRest({} as CampaignKeys, {} as Identity, stored(ids)))?.characters.map(({ characterId }) => characterId);
    expect(await order(['b', 'c', 'a'])).toEqual(['a', 'b', 'c']);
    expect(await order(['c', 'a', 'b'])).toEqual(['a', 'b', 'c']);
  });
});
