/** Experience points of a distribution count once, also when the answer to a save gets lost */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AdvancementLedger } from '../advancements';
import type { OpenLedger } from '../advancementStore';
import { prepareAward, settleAward, storeAward } from '../distributionAward';
import { sendingOf, type Sending } from '../distributionSending';
import { DEFAULT_CHARACTER_RULES } from '../rules';
import { LevelUnknownError } from '../trustedEntries';

const [ALICE, BRAM] = ['0193a1b2-0000-7000-8000-0000000000a1', '0193a1b2-0000-7000-8000-0000000000b2'];
const told = vi.hoisted(() => vi.fn(async () => undefined));
/** `refused`: the next save is turned down; `lost`: the next save is stored, but its answer never comes; `silent`: afterwards the ledger can't be read once */
const server = vi.hoisted(() => ({ ledger: null as AdvancementLedger | null, lost: false, refused: false, silent: false, down: false, saves: 0 }));
const open = () => ({ ledger: server.ledger, handle: null, unreadable: false }) as unknown as OpenLedger;
vi.mock('../../characters/sharing', () => ({ openGrantedSection: async () => ({ ok: false }) }));
vi.mock('../../characters/client', () => ({ fetchCampaignRecords: async () => [] }));
vi.mock('../advancementStore', () => ({
  fetchCharacterRules: async () => DEFAULT_CHARACTER_RULES,
  notifyAdvancement: told,
  loadLedger: async () => {
    if (server.down) {
      server.down = false;
      throw new Error('unreachable');
    }
    return open();
  },
  updateLedger: async (_campaign: string, _keys: unknown, _identity: unknown, _ledger: OpenLedger, change: (current: AdvancementLedger) => AdvancementLedger) => {
    const next = change(server.ledger!);
    if (next === server.ledger) return open();
    if (server.refused) {
      Object.assign(server, { refused: false, down: server.silent });
      throw Object.assign(new Error('refused'), { status: 409 });
    }
    server.ledger = next;
    server.saves += 1;
    if (!server.lost) return open();
    Object.assign(server, { lost: false, down: server.silent });
    throw new Error('no answer');
  },
}));

const KEYS = {} as never;
const ME = { userId: 'dm' } as never;
/** One click on "Distribute", once coins and items are stored where there are any */
async function click(attempt: Sending<unknown>, xp: Record<string, number>) {
  const award = await prepareAward('campaign', KEYS, ME, xp, () => 1);
  if (award) await storeAward('campaign', KEYS, ME, award, 'Loot', attempt);
}
const totals = () => [ALICE, BRAM].map((id) => server.ledger!.characters[id]?.xp);

beforeEach(() => Object.assign(server, { ledger: { v: 1, characters: {}, log: [], handled: [] }, lost: false, refused: false, silent: false, down: false, saves: 0 }));
afterEach(() => told.mockClear());

it('counts at once when the answer got lost and the ledger can be asked', async () => {
  server.lost = true;
  await click(sendingOf(null, {}), { [ALICE]: 10, [BRAM]: 10 });
  expect([totals(), server.saves, told.mock.calls]).toEqual([[10, 10], 1, [['campaign', 'xp_awarded', [ALICE, BRAM]]]]);
});

it('counts once and tells once when the member confirms again', async () => {
  const attempt = sendingOf(null, {});
  Object.assign(server, { lost: true, silent: true });
  await expect(click(attempt, { [ALICE]: 10, [BRAM]: 25 })).rejects.toThrow('no answer');
  expect(told).not.toHaveBeenCalled();
  await click(attempt, { [ALICE]: 10, [BRAM]: 25 });
  expect([totals(), server.saves, told.mock.calls.length]).toEqual([[10, 25], 1, 1]);
});

it('counts a second distribution of the same amount again', async () => {
  await click(sendingOf(null, {}), { [ALICE]: 10 });
  await click(sendingOf(null, {}), { [ALICE]: 10 });
  expect(totals()).toEqual([20, undefined]);
});

it('tells nobody about experience points taken away, and needs nothing without any', async () => {
  server.ledger = { ...server.ledger!, characters: { [ALICE]: { xp: 900, level: null } } } as AdvancementLedger;
  await click(sendingOf(null, {}), { [ALICE]: -100, [BRAM]: 0 });
  expect([totals(), told.mock.calls.length, await prepareAward('campaign', KEYS, ME, { [BRAM]: 0 }, () => 1)]).toEqual([[800, undefined], 0, null]);
});

it('names whose level nobody can tell before anything is stored', async () => {
  await expect(prepareAward('campaign', KEYS, ME, { [ALICE]: 10 }, () => undefined)).rejects.toBeInstanceOf(LevelUnknownError);
});

it.each([false, true])('takes the amount entered after a save that surely failed (ledger out of reach: %s)', async (silent) => {
  const first = sendingOf<Record<string, number>>(null, { [ALICE]: 100 });
  Object.assign(server, { refused: true, silent });
  await expect(click(first, { [ALICE]: 100 })).rejects.toThrow('refused');
  expect(first.state).toBe('open');
  const second = sendingOf<Record<string, number>>(first, { [ALICE]: 250 });
  expect(second).not.toBe(first);
  await click(second, second.plan);
  expect([totals()[0], second.state]).toEqual([250, 'stored']);
});

it('keeps the first amount when an unclear save did arrive, and lets go of one that did not', async () => {
  const first = sendingOf<Record<string, number>>(null, { [ALICE]: 100 });
  Object.assign(server, { lost: true, silent: true });
  await expect(click(first, { [ALICE]: 100 })).rejects.toThrow('no answer');
  expect(first.state).toBe('unclear');
  await settleAward('campaign', KEYS, ME, first);
  expect(first.state).toBe('stored');
  await click(first, first.plan);
  expect([totals()[0], server.saves]).toEqual([100, 1]);
  const never: Sending<unknown> = { ...sendingOf(null, {}), entryIds: { 'xp:5': 'nowhere' }, state: 'unclear' };
  await settleAward('campaign', KEYS, ME, never);
  expect(never.state).toBe('open');
});

it('stays stored when coins and items are and only the experience points fail', async () => {
  const attempt = sendingOf(null, {});
  attempt.state = 'stored';
  server.refused = true;
  await expect(click(attempt, { [ALICE]: 100 })).rejects.toThrow('refused');
  expect(attempt.state).toBe('stored');
});
