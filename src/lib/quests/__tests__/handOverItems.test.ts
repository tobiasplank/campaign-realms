/**
 * Taking the items of a quest at its end (questHoldings.ts), against answers
 * as the server gives them: the one with every entry of the campaign names
 * nobody to seal for, only one about named holders does.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { sent, ledger, npcs, CHAR, REST, CHEST, GUARD, REF } = vi.hoisted(() => {
  const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
  return { sent: [] as { holder: string; quantity: number }[], ledger: { all: [] as unknown[], now: [] as unknown[] }, npcs: { records: [] as unknown[], equipment: new Map<string, unknown>() }, CHAR: id(1), REST: id(2), CHEST: id(3), GUARD: id(4), REF: `campaign:${id(9)}@1` };
});

vi.mock('../../campaign/inventoryStore', async (original) => {
  const real = await original<typeof import('../../campaign/inventoryStore')>();
  return {
    ...real,
    fetchAllInventory: async () => ({ entries: ledger.all, authors: {}, owners: {}, members: {}, storageChanges: {} }),
    fetchInventory: async (_campaign: string, characters: string[], parties: string[]) => ({
      entries: ledger.now,
      authors: {},
      owners: Object.fromEntries(characters.map((who) => [who, {}])),
      members: Object.fromEntries(parties.map((party) => [party, [{}]])),
      storageChanges: Object.fromEntries(parties.map((party) => [party, 1])),
    }),
    openInventory: async (_campaign: string, { entries }: { entries: unknown[] }) => ({ entries, unreadableHolders: [] }),
    recordInventoryChanges: async (_campaign: string, _keys: unknown, _me: unknown, to: { owners: object; members: object; storageChanges: object }, drafts: { characterId?: string; partyId?: string; items: { quantity: number }[] }[]) => {
      for (const { characterId, partyId, items } of drafts) {
        if (characterId ? !(characterId in to.owners) : !(partyId! in to.members && partyId! in to.storageChanges)) throw new Error('nobody to seal for');
        sent.push({ holder: characterId ?? `party:${partyId}`, quantity: items.reduce((sum, { quantity }) => sum + quantity, 0) });
      }
      return [];
    },
  };
});
vi.mock('../../campaign/keys', () => ({ ensureCampaignKeys: async () => ({}) }));
vi.mock('../../campaign/currencyStore', async () => ({ loadCurrencyBook: async () => ({ book: (await import('../../campaign/currency')).defaultCurrencyBook(), unreadable: false }) }));
vi.mock('../../items/conditionStore', () => ({ loadConditionSettings: async () => ({ settings: null, unreadable: false }) }));
vi.mock('../../srd/wizardSources', () => ({ loadWizardSources: async () => [] }));
vi.mock('../../characters/campaignContext', () => ({ loadCampaignContext: async () => ({ memberships: [{ partyId: CHEST, characterId: CHAR, status: 'active' }], library: { ruleset: { manifest: {} }, entries: [] }, revisions: [] }) }));
vi.mock('../../campaign/characterCards', () => ({ openCharacterCards: async () => new Map() }));
vi.mock('../../npcs/client', () => ({ fetchNpcs: async () => ({ records: npcs.records }), openNpcSection: async () => null }));
vi.mock('../../npcs/carry', () => ({ npcEquipment: async () => npcs.equipment }));
vi.mock('../../campaign/startingEquipment', () => ({ loadCharacterBases: async () => new Map([CHAR, REST].map((id) => [id, { equipment: { items: [], coins: 0 }, incomplete: false }])) }));

import type { Identity } from '../../crypto/identity';
import type { CampaignCharacterRecord } from '../../characters/wire';
import { handOverItems, loadQuestHoldings } from '../questHoldings';

const entry = (n: number, holder: { characterId: string } | { partyId: string }, quantity: number) => ({
  entry: { id: `e${n}`, characterId: null, partyId: null, ...holder, createdAt: `2026-12-31T10:00:0${n}Z`, status: 'applied', distributionId: null, authorRole: 'dm', authorIsDm: true },
  change: { v: 2, id: `c${n}`, ...holder, coins: {}, items: [{ ref: REF, quantity }], reason: '' },
});
const hand = (need: number, contractors: string[] = []) => handOverItems({ campaignId: 'c', identity: {} as Identity, isDm: true, records: [REST, CHAR].map((id) => ({ id, status: 'complete' }) as CampaignCharacterRecord) }, [{ ref: REF, need, reason: 'Quest' }], { parties: [], characters: contractors });

beforeEach(() => {
  sent.length = 0;
  npcs.records = [];
  npcs.equipment = new Map();
  ledger.all = ledger.now = [entry(1, { partyId: CHEST }, 3), entry(2, { characterId: CHAR }, 4)];
});

it('takes from the chest and the characters, each with someone to seal for', async () => {
  expect(await hand(5)).toEqual([{ ref: REF, given: 5, missing: 0 }]);
  expect(sent).toEqual([{ holder: `party:${CHEST}`, quantity: -3 }, { holder: CHAR, quantity: -2 }]);
});

it('takes no more than is there when it is booked', async () => {
  ledger.now = [entry(1, { partyId: CHEST }, 1), entry(2, { characterId: CHAR }, 1)];
  expect(await hand(5)).toEqual([{ ref: REF, given: 2, missing: 3 }]);
  expect(sent).toEqual([{ holder: `party:${CHEST}`, quantity: -1 }, { holder: CHAR, quantity: -1 }]);
});

it('books nothing when nobody has any', async () => {
  ledger.all = ledger.now = [];
  expect(await hand(5)).toEqual([{ ref: REF, given: 0, missing: 5 }]);
  expect(sent).toEqual([]);
});

it('takes from who took the quest on before the others, and last from characters without a party', async () => {
  ledger.all = ledger.now = [entry(1, { characterId: REST }, 2), entry(2, { characterId: CHAR }, 2), entry(3, { partyId: CHEST }, 1)];
  await hand(2);
  expect(sent.splice(0)).toEqual([{ holder: `party:${CHEST}`, quantity: -1 }, { holder: CHAR, quantity: -1 }]);
  await hand(2, [REST]);
  expect(sent).toEqual([{ holder: `party:${CHEST}`, quantity: -1 }, { holder: REST, quantity: -1 }]);
});

describe('an NPC with class levels', () => {
  const load = () => loadQuestHoldings({ campaignId: 'c', identity: {} as Identity, isDm: true, records: [] });
  beforeEach(() => {
    ledger.all = ledger.now = [];
    npcs.records = [{ id: GUARD, settings: { combat: 'build' } }];
  });

  it('is asked for what it started with', async () => {
    npcs.equipment.set(GUARD, { items: [{ item: REF, quantity: 1 }], coins: 0 });
    expect(await hand(5)).toEqual([{ ref: REF, given: 1, missing: 4 }]);
    expect(sent).toEqual([{ holder: GUARD, quantity: -1 }]);
  });

  it('is named instead of counted while its sheet can not be read', async () => {
    expect((await load())?.unread).toEqual([GUARD]);
  });
});
