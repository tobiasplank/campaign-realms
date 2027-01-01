/** Experience Points and levels a former member wrote last and nobody confirmed: nobody gains a level from them, nobody loses one */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormerMark } from '../../crypto/formerMembers';
import { earnedLevel } from '../../rules/srd521/advancement';
import { emptyLedger, type AdvancementLedger } from '../advancements';

const CHARACTER = '01900000-0000-7000-8000-000000000001';
const { stored, saved } = vi.hoisted(() => ({ stored: { opens: true, ledger: null as unknown, former: undefined as unknown }, saved: vi.fn() }));

vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<typeof import('../../campaignContent/client')>()),
  fetchCampaignContent: async () => [{}],
  openCampaignContent: async () =>
    stored.opens ? { ok: true, value: { kind: 'advancements', payload: stored.ledger }, handle: { id: 'ledger', ...(stored.former ? { former: stored.former } : {}) }, rollback: false } : { ok: false, reason: 'damaged' },
  saveCampaignContent: saved,
}));
vi.mock('../rollStream', async (original) => ({ ...(await original<typeof import('../rollStream')>()), fetchStreamMessages: async () => [] }));

import { loadStanding, setXpTotal, type StandingInput } from '../advancementStore';

const keys = { keys: {} } as unknown as Parameters<typeof loadStanding>[1];
const identity = { userId: 'dm' } as unknown as Parameters<typeof loadStanding>[2];
const ledger: AdvancementLedger = { ...emptyLedger(), characters: { [CHARACTER]: { xp: 48000, level: 9 } } };
const input = (advancement: 'xp' | 'milestone', level: number): StandingInput => ({ campaignId: 'c', characterId: CHARACTER, ownerId: 'o', level, rules: { advancement, playerAdvancement: 'none' } });
/** The level the character page and the level-up wizard allow */
const allowed = async (advancement: 'xp' | 'milestone', level: number) => {
  const { standing } = await loadStanding(input(advancement, level), keys, identity);
  return earnedLevel({ advancement, xp: standing?.xp, grantedLevel: standing?.level ?? null, floor: level });
};
const mark = (state: 'confirmed' | 'vouched' | 'unconfirmed') => ({ state }) as unknown as FormerMark;

describe('loadStanding', () => {
  beforeEach(() => {
    Object.assign(stored, { opens: true, ledger, former: undefined });
    saved.mockReset();
  });

  it.each([undefined, mark('confirmed'), mark('vouched')])('gives what a member or a DM stands for', async (former) => {
    stored.former = former;
    expect(await loadStanding(input('xp', 1), keys, identity)).toMatchObject({ standing: { xp: 48000, level: 9 }, waits: null });
    expect(await allowed('xp', 1)).toBe(9);
    expect(await allowed('milestone', 1)).toBe(9);
  });

  it.each(['xp', 'milestone'] as const)('gives nothing nobody confirmed, and takes nothing away (%s)', async (advancement) => {
    stored.former = mark('unconfirmed');
    expect(await loadStanding(input(advancement, 1), keys, identity)).toEqual({ standing: null, waits: 'unconfirmed', pending: [], entered: [] });
    expect(await allowed(advancement, 1)).toBe(1);
    expect(await allowed(advancement, 9)).toBe(9);
  });

  it('says so when the ledger does not open', async () => {
    stored.opens = false;
    expect(await loadStanding(input('xp', 4), keys, identity)).toEqual({ standing: null, waits: 'unreadable', pending: [], entered: [] });
    expect(await allowed('xp', 4)).toBe(4);
  });

  it('writes nothing on top of it', async () => {
    stored.former = mark('unconfirmed');
    await expect(setXpTotal({ ...input('xp', 9), total: 50000, reason: '' }, keys, identity)).rejects.toMatchObject({ status: 409 });
    expect(saved).not.toHaveBeenCalled();
  });
});
