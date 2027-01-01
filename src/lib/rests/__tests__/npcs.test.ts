import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterApiError } from '../../characters/client';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { emptyStatBlockPlay } from '../../npcs/statBlock';
import type { MonsterData } from '../../srd/schema';
import { restCreature, restNpcs, travelsAlong } from '../npcs';

const remote = vi.hoisted(() => ({ list: vi.fn(), open: vi.fn(), save: vi.fn() }));
vi.mock('../../npcs/client', () => ({ fetchNpcs: remote.list, openNpcSection: vi.fn(), openNpcSectionWith: remote.open }));
vi.mock('../../npcs/saving', () => ({ saveNpcSection: remote.save }));

const text = (value: string) => [{ type: 'text' as const, text: { en: value } }];
const wolf = { hitPoints: { average: 11, formula: '2d8+2' }, sections: { actions: { entries: [{ name: { en: 'Howl (Recharge after a Short or Long Rest)' }, text: text('Howls.') }] } } } as unknown as MonsterData;
const row = (partyId: string, characterId: string, status: 'active' | 'requested' = 'active') => ({ partyId, characterId, status, createdAt: '' });
const keys = {} as unknown as CampaignKeys;
const identity = {} as unknown as Identity;
const rest = { id: 'r', at: 1, minutes: 480 };

describe('who travels along', () => {
  const parties = [{ id: 'heroes', cast: 'pc' as const }, { id: 'others', cast: 'pc' as const }, { id: 'bandits', cast: 'npc' as const }];
  const rows = [row('heroes', 'mira'), row('heroes', 'wolf'), row('heroes', 'asks', 'requested'), row('others', 'bram'), row('others', 'horse'), row('bandits', 'mira'), row('bandits', 'thug')];
  it('are the accepted members of the party that rests', () => {
    expect([...travelsAlong(parties, rows, 'others', new Set(['bram']))]).toEqual(['horse']);
  });
  it('are found through the resting characters when no party is chosen, never in a party of NPCs', () => {
    expect([...travelsAlong(parties, rows, undefined, new Set(['mira']))]).toEqual(['wolf']);
    expect(travelsAlong(parties, rows, undefined, new Set()).size).toBe(0);
  });
});

describe('a creature that rests', () => {
  const hurt = { ...emptyStatBlockPlay(), damage: 5 };
  it('has all its hit points after a long rest and none back after a short one', () => {
    expect(restCreature(hurt, wolf, 480)?.damage).toBe(0);
    expect(restCreature(hurt, wolf, 60)?.damage).toBe(5);
  });
  it('gains nothing at 0 hit points or in too short a time', () => {
    expect(restCreature({ ...hurt, damage: 11 }, wolf, 480)).toBeNull();
    expect(restCreature(hurt, wolf, 30)).toBeNull();
  });
});

describe('booking on the sheets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    remote.list.mockResolvedValue({ records: ['wolf', 'horse'].map((id) => ({ id, settings: { combat: 'statblock' } })) });
    remote.open.mockImplementation(async (_record: unknown, section: string) => (section === 'sheet' ? { ok: true, value: { statBlock: wolf } } : { ok: true, value: { ...emptyStatBlockPlay(), damage: 5 }, handle: {} }));
  });
  it('tries again on the newest sheet when someone else stored it first', async () => {
    remote.save.mockRejectedValueOnce(new CharacterApiError(409, 'conflict')).mockResolvedValue({});
    expect(await restNpcs('c', ['wolf'], rest, keys, identity)).toEqual({ failed: [], unconfirmed: [] });
    expect(remote.save).toHaveBeenCalledTimes(2);
    expect(remote.save.mock.calls[1][3].damage).toBe(0);
  });
  it('says for how many it failed and goes on with the others', async () => {
    remote.save.mockRejectedValueOnce(new CharacterApiError(500, 'no')).mockResolvedValue({});
    expect(await restNpcs('c', ['wolf', 'horse'], rest, keys, identity)).toEqual({ failed: ['wolf'], unconfirmed: [] });
    expect(remote.save).toHaveBeenCalledTimes(2);
  });
  it('leaves a sheet alone whose author is gone and nobody confirmed', async () => {
    const opened = remote.open.getMockImplementation()!;
    for (const part of ['sheet', 'state']) {
      remote.open.mockImplementation(async (record: unknown, section: string) => ({ ...(await opened(record, section)), ...(section === part && { former: { state: 'unconfirmed', by: 'Ole' } }) }));
      expect(await restNpcs('c', ['wolf'], rest, keys, identity)).toEqual({ failed: [], unconfirmed: ['wolf'] });
    }
    expect(remote.save).not.toHaveBeenCalled();
  });
});
