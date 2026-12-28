/** Accepting experience for a character whose card can't be opened never starts from a guessed level */
import { expect, it, vi } from 'vitest';
import type { CampaignCharacterRecord } from '../../characters/wire';
import { xpForLevel } from '../../rules/srd521/advancement';
import { AlreadyDecidedError } from '../alreadyDecided';
import type { AdvancementLedger, OpenRequest } from '../advancements';
import type { OpenLedger } from '../advancementStore';
import { answerAdvancement, LevelUnknownError } from '../answerAdvancement';

const sheet = vi.hoisted(() => ({ level: null as number | null }));
const told = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../characters/sharing', () => ({ openGrantedSection: async () => (sheet.level === null ? { ok: false } : { ok: true, value: { build: { level: sheet.level } } }) }));
vi.mock('../advancementStore', () => ({
  notifyAdvancement: told,
  updateLedger: async (_campaign: string, _keys: unknown, _identity: unknown, ledger: OpenLedger, change: (current: AdvancementLedger) => AdvancementLedger) => ({ ...ledger, ledger: change(ledger.ledger) }),
}));

const ID = '0193a1b2-0000-7000-8000-0000000000a1';
const request = { id: 'r', senderId: 'tam', createdAt: '2026-12-28T00:00:00Z', request: { v: 1, kind: 'xp', characterId: ID, amount: 50, reason: '' } } as unknown as OpenRequest;
const accept = async (characters: AdvancementLedger['characters'], cardLevel?: number) => {
  const ledger = { ledger: { v: 1, characters, log: [], handled: [] }, handle: null, unreadable: false } as unknown as OpenLedger;
  const input = { campaignId: ID, ledger, records: [{ id: ID, sections: {}, owner: {} }] as unknown as CampaignCharacterRecord[] } as unknown as Parameters<typeof answerAdvancement>[0];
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
  const input = { campaignId: ID, ledger, records: [] } as unknown as Parameters<typeof answerAdvancement>[0];
  await expect(answerAdvancement(input, request, accepting, 3)).rejects.toBeInstanceOf(AlreadyDecidedError);
  expect(told).not.toHaveBeenCalled();
});
