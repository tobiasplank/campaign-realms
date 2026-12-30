/** What the distribution opens with after a fight, at its end and later from the past fights */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Combatant, EncounterState } from '../../../lib/encounters/state';
import type { LootPrefill } from '../../../lib/items/lootPrefill';
import { handOverLoot, type FightLoot } from '../lootHandoff';

const { stored, fillFightGear } = vi.hoisted(() => ({ stored: [] as unknown[], fillFightGear: vi.fn(async () => undefined) }));
vi.mock('../../../lib/items/lootPrefill', () => ({ storeLootPrefill: (_campaign: string, loot: LootPrefill) => void stored.push(loot) }));
vi.mock('../../../lib/encounters/opponents', () => ({ loadOpponentFacts: async () => new Map() }));
vi.mock('../../../lib/encounters/conceal', () => ({ playerView: (state: EncounterState) => state }));
vi.mock('../npcGear', () => ({ fillFightGear }));

const NPC = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const defeated = [
  { pid: 'n1', npcId: NPC, kind: 'npc', side: 'enemies', health: 'defeated', source: null },
  { pid: 'm1', npcId: null, kind: 'monster', side: 'enemies', health: 'defeated', source: null },
] as unknown as Combatant[];
const reward = { mode: 'planned', groups: [{ pids: ['n1'], loot: [{ ref: 'srd:item:rope', quantity: 1 }] }], items: [], coins: { gp: 5 } };
const input = (result: FightLoot['result'], known: string | null = null) =>
  ({
    campaignId: 'c',
    keys: {},
    identity: {},
    sources: [],
    dictionary: {},
    state: { title: 'Rats', combatants: defeated, attacks: [], reward },
    fight: { id: NPC, known },
    result,
    defeated,
    creatures: new Map(),
    items: { items: [], byRef: new Map(), stages: [], wearAuto: false },
  }) as unknown as FightLoot;

beforeEach(() => void (stored.length = 0));
afterEach(() => vi.clearAllMocks());

it('names the defeated NPCs, so what is handed out leaves their inventories, and that the past fights still offer it', async () => {
  await handOverLoot(input('victory'));
  expect(stored[0]).toMatchObject({ npcs: { ids: [NPC], planned: { items: [{ ref: 'srd:item:rope', quantity: 1 }], coins: { gp: 5 } } }, stillOffered: true });
  expect(fillFightGear).toHaveBeenCalledWith('c', {}, {}, [], {}, [NPC]);
});

it('says nothing of an offer once the reward was handed out or skipped by a distribution before', async () => {
  await handOverLoot(input('victory', NPC));
  expect(stored[0]).toHaveProperty('npcs');
  expect(stored[0]).not.toHaveProperty('stillOffered');
});

it('leaves the inventories of NPCs alone after a defeat, and goes on when filling them fails', async () => {
  await handOverLoot(input('defeat'));
  expect(stored[0]).not.toHaveProperty('npcs');
  expect(fillFightGear).not.toHaveBeenCalled();
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  fillFightGear.mockRejectedValueOnce(new Error());
  await handOverLoot(input('victory'));
  expect(stored[1]).toHaveProperty('npcs');
  expect(said).toHaveBeenCalledOnce();
});
