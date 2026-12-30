/** Accepting experience for a character whose card can't be opened never starts from a guessed level */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { xpForLevel } from '../../rules/srd521/advancement';
import { AlreadyDecidedError } from '../alreadyDecided';
import type { AdvancementLedger, OpenRequest } from '../advancements';
import type { OpenLedger } from '../advancementStore';
import { answerAdvancement } from '../answerAdvancement';
import { DEFAULT_CHARACTER_RULES } from '../rules';
import { LevelUnknownError } from '../trustedEntries';

const sheet = vi.hoisted(() => ({ level: null as number | null }));
const told = vi.hoisted(() => vi.fn(async () => undefined));
/** `stored`: what the server holds; `lost`: the next save is stored, but its answer never comes */
const server = vi.hoisted(() => ({ stored: null as OpenLedger | null, lost: false, reachable: true }));
vi.mock('../../characters/sharing', () => ({ openGrantedSection: async () => (sheet.level === null ? { ok: false } : { ok: true, value: { build: { level: sheet.level } } }) }));
vi.mock('../../characters/client', () => ({ fetchCampaignRecords: async () => [{ id: ID, sections: {}, owner: {} }] }));
vi.mock('../advancementStore', () => ({
  fetchCharacterRules: async () => DEFAULT_CHARACTER_RULES,
  notifyAdvancement: told,
  loadLedger: async () => {
    if (!server.reachable || !server.stored) throw new Error('unreachable');
    return server.stored;
  },
  updateLedger: async (_campaign: string, _keys: unknown, _identity: unknown, ledger: OpenLedger, change: (current: AdvancementLedger) => AdvancementLedger) => {
    const next = { ...ledger, ledger: change((server.stored ?? ledger).ledger) };
    if (!server.lost) return next;
    server.stored = next;
    server.lost = false;
    throw new Error('no answer');
  },
}));

const ID = '0193a1b2-0000-7000-8000-0000000000a1';
const request = { id: 'r', senderId: 'tam', createdAt: '2026-12-28T00:00:00Z', request: { v: 1, kind: 'xp', characterId: ID, amount: 50, reason: '' } } as unknown as OpenRequest;
const accept = async (characters: AdvancementLedger['characters'], cardLevel?: number) => {
  const ledger = { ledger: { v: 1, characters, log: [], handled: [] }, handle: null, unreadable: false } as unknown as OpenLedger;
  const input = { campaignId: ID, ledger } as unknown as Parameters<typeof answerAdvancement>[0];
  return (await answerAdvancement(input, request, true, cardLevel)).ledger.characters[ID].xp;
};

it('starts from the card, else from the sheet', async () => {
  expect(await accept({}, 3)).toBe(xpForLevel(3) + 50);
  sheet.level = 5;
  expect(await accept({})).toBe(xpForLevel(5) + 50);
});

it('fails when neither says the level, unless there is a total already', async () => {
  sheet.level = null;
  await expect(accept({})).rejects.toBeInstanceOf(LevelUnknownError);
  expect(await accept({ [ID]: { xp: 900, level: null } })).toBe(950);
});

it.each([true, false])('says when another DM role was faster, and tells the player nothing (accepting: %s)', async (accepting) => {
  told.mockClear();
  const ledger = { ledger: { v: 1, characters: {}, log: [], handled: ['r'] }, handle: null, unreadable: false } as unknown as OpenLedger;
  const input = { campaignId: ID, ledger } as unknown as Parameters<typeof answerAdvancement>[0];
  await expect(answerAdvancement(input, request, accepting, 3)).rejects.toBeInstanceOf(AlreadyDecidedError);
  expect(told).not.toHaveBeenCalled();
});

describe('a booking whose answer got lost', () => {
  const empty = { ledger: { v: 1, characters: { [ID]: { xp: 900, level: null } }, log: [], handled: [] }, handle: null, unreadable: false } as unknown as OpenLedger;
  const input = { campaignId: ID, ledger: empty } as unknown as Parameters<typeof answerAdvancement>[0];
  const xp = (ledger: OpenLedger) => ledger.ledger.characters[ID].xp;
  const lose = (id: string, reachable: boolean) => {
    told.mockClear();
    Object.assign(server, { stored: null, lost: true, reachable });
    return { ...request, id };
  };
  afterEach(() => void Object.assign(server, { stored: null, lost: false, reachable: true }));

  it('counts at once when the ledger can be asked', async () => {
    expect(xp(await answerAdvancement(input, lose('a', true), true, 3))).toBe(950);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('counts with the second click, once, and tells the player once', async () => {
    const open = lose('b', false);
    await expect(answerAdvancement(input, open, true, 3)).rejects.toThrow('no answer');
    expect(told).not.toHaveBeenCalled();
    server.reachable = true;
    expect(xp(await answerAdvancement(input, open, true, 3))).toBe(950);
    await expect(answerAdvancement(input, open, true, 3)).rejects.toBeInstanceOf(AlreadyDecidedError);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('tells the player once when two clicks find it booked at the same time', async () => {
    const open = lose('d', false);
    await expect(answerAdvancement(input, open, true, 3)).rejects.toThrow('no answer');
    server.reachable = true;
    const both = await Promise.all([1, 2].map(() => answerAdvancement(input, open, true, 3)));
    expect(both.map(xp)).toEqual([950, 950]);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('tells the player also when the second click declines, which comes too late', async () => {
    const open = lose('c', false);
    await expect(answerAdvancement(input, open, true, 3)).rejects.toThrow('no answer');
    server.reachable = true;
    await expect(answerAdvancement(input, open, false, 3)).rejects.toBeInstanceOf(AlreadyDecidedError);
    expect(told).toHaveBeenCalledTimes(1);
  });
});
