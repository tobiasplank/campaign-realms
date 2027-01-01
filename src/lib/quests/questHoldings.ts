/**
 * What the holders of quest items have now (plan 20261221_plan_next_stage/07,
 * phase 3b), and what leaves them when a quest is over. DM roles count every
 * character, NPC and chest; everyone else only their own characters and the
 * chests of their parties, which they can open anyway. Loaded only when a
 * quest names items: deriving the starting equipment takes the whole rules.
 */
import { openCharacterCards, type CardSummary } from '../campaign/characterCards';
import type { CurrencyBook } from '../campaign/currency';
import { loadCurrencyBook } from '../campaign/currencyStore';
import type { HeldItem } from '../campaign/inventory';
import { entryCounts, fetchAllInventory, fetchInventory, holdingsOf, openInventory, orderedItems, partyHolder, recordInventoryChanges, sendOnTop, type ChangeDraft, type OpenedEntry } from '../campaign/inventoryStore';
import { ensureCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { fetchMemberships, partiesOf } from '../campaign/parties';
import { loadCharacterBases, type StartingEquipment } from '../campaign/startingEquipment';
import { loadCampaignContext } from '../characters/campaignContext';
import { fetchOwnCharacters } from '../characters/client';
import type { CampaignCharacterRecord } from '../characters/wire';
import { openNpcSection } from '../npcs/client';
import { fetchCheckedNpcs } from '../npcs/formerValues';
import { commonerContentSources } from '../campaignContent/characterContent';
import { npcEquipment } from '../npcs/carry';
import { createRulesContent } from '../rules/srd521/content';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { loadCharacterSheets } from '../encounters/initiative';
import type { ConditionSettings } from '../items/conditions';
import { loadConditionSettings } from '../items/conditionStore';
import { contentKey } from '../srd/content';
import { loadWizardSources } from '../srd/wizardSources';
import { contractorHolders } from '.';
import type { QuestPayload } from './quest';
import { contractorsFirst, handOver, handedOver, type HandOverLine, type HandedOver, type QuestItemHolder } from './questItems';

export type HolderCard = Pick<CardSummary, 'name' | 'portrait' | 'art'>;

export interface QuestHoldings {
  /** Whose things can be told, in the order they are emptied: chests, characters of a party, NPCs, everyone else */
  holders: QuestItemHolder[];
  /** Holders whose things can't be read completely right now; they are not counted */
  unread: string[];
  /** Names and pictures of characters and NPCs, for DM roles */
  cards: ReadonlyMap<string, HolderCard>;
  /** The shop that got the last pieces of the item that left; null when nobody sold any */
  soldTo: (ref: string) => string | null;
  /** What characters sell in orders that still wait; they hold it until the order is booked */
  ordered: ReadonlyMap<string, readonly HeldItem[]>;
}

interface HoldingsInput {
  campaignId: string;
  identity: Identity;
  isDm: boolean;
  records: readonly CampaignCharacterRecord[];
}

interface CountInput {
  entries: readonly OpenedEntry[];
  book: CurrencyBook;
  conditions: ConditionSettings | null;
  /** Ledger keys of everyone who counts, in the order they are asked */
  ids: readonly string[];
  /** Characters whose starting equipment is known */
  equipment: ReadonlyMap<string, StartingEquipment>;
  /** Of those in `ids`: characters and NPCs with class levels need their starting equipment, other NPCs and chests have none */
  characters: ReadonlySet<string>;
  unreadable: readonly string[];
}

/** Someone with an unread entry or an unknown start may have less than it seems: they are named instead of counted */
export function countHolders({ entries, book, conditions, ids, equipment, characters, unreadable }: CountInput): Pick<QuestHoldings, 'holders' | 'unread'> {
  const closed = new Set(unreadable);
  const unread = ids.filter((id) => closed.has(id) || (characters.has(id) && !equipment.has(id)));
  const holders = ids.filter((id) => !unread.includes(id)).map((holder) => ({ holder, items: holdingsOf(entries, holder, book, equipment.get(holder), conditions).items }));
  return { holders, unread };
}

/** The shop the item went to last, as long as nobody took it out of an inventory in another way since */
export function lastSale(entries: readonly OpenedEntry[], ref: string, book: CurrencyBook, conditions: ConditionSettings | null): string | null {
  const key = contentKey(ref);
  const left = entries.filter((opened) => opened.change.items.some((item) => 'ref' in item && item.quantity < 0 && contentKey(item.ref) === key) && entryCounts(opened, entries, book, conditions));
  const last = left.sort((a, b) => b.entry.createdAt.localeCompare(a.entry.createdAt)).at(0);
  return last?.change.kind === 'shop' ? (last.change.shop?.id ?? null) : null;
}

const settingsOf = async (campaignId: string, keys: CampaignKeys, identity: Identity) => {
  const [currencies, stages] = await Promise.all([loadCurrencyBook(campaignId, keys, identity), loadConditionSettings(campaignId, keys, identity)]);
  if (currencies.unreadable || stages.unreadable) throw new Error('settings-unread');
  return { book: currencies.book, conditions: stages.settings };
};

/** Of player characters and NPCs; one whose card stays closed is counted without a name */
async function openCards(campaignId: string, records: readonly CampaignCharacterRecord[], keys: CampaignKeys, identity: Identity) {
  const [cards, list] = await Promise.all([openCharacterCards(campaignId, records, identity), fetchCheckedNpcs(campaignId, keys, identity)]);
  const all = new Map<string, HolderCard>(cards);
  await Promise.all(
    list.records.map(async (record) => {
      const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
      if (card?.ok) all.set(record.id, { name: card.value.name, portrait: card.value.portrait ?? null, art: card.value.art });
    }),
  );
  return { all, list };
}

async function loadAll({ campaignId, identity, records }: HoldingsInput, keys: CampaignKeys) {
  const complete = records.filter(({ status }) => status === 'complete');
  const [response, settings, sources, context, cards] = await Promise.all([
    fetchAllInventory(campaignId),
    settingsOf(campaignId, keys, identity),
    loadWizardSources(),
    loadCampaignContext(campaignId, keys, identity),
    openCards(campaignId, records, keys, identity),
  ]);
  const [opened, bases] = await Promise.all([openInventory(campaignId, response, { kind: 'dm', keys }), loadCharacterBases(campaignId, complete, keys, identity, sources, context)]);
  const { manifest } = context.library.ruleset;
  const npcs = await npcEquipment(cards.list, keys, identity, () => createRulesContent(commonerContentSources(sources, manifest, context.library.entries, context.revisions)));
  // Only NPCs with class levels start with something; one whose sheet stays closed is named instead of counted
  const characters = new Set([...complete.map(({ id }) => id), ...cards.list.records.filter(({ settings: { combat } }) => combat === 'build').map(({ id }) => id)]);
  const players = complete.map(({ id }) => id);
  const active = new Set(context.memberships.flatMap(({ characterId, status }) => (status === 'active' ? characterId : [])));
  const parties = [...new Set([...context.memberships.map(({ partyId }) => partyId), ...response.entries.flatMap(({ partyId }) => partyId ?? [])])];
  return {
    opened,
    settings,
    memberships: context.memberships,
    cards: cards.all,
    count: {
      ids: [...parties.map(partyHolder), ...players.filter((id) => active.has(id)), ...cards.list.records.map(({ id }) => id), ...players.filter((id) => !active.has(id))],
      characters,
      equipment: new Map([...[...bases].flatMap(([id, base]) => (base.incomplete ? [] : [[id, base.equipment] as const])), ...npcs]),
    },
  };
}

async function loadOwn({ campaignId, identity }: HoldingsInput, keys: CampaignKeys) {
  const [own, memberships, settings, sources] = await Promise.all([fetchOwnCharacters(), fetchMemberships(campaignId), settingsOf(campaignId, keys, identity), loadWizardSources()]);
  const mine = own.filter((record) => record.campaignId === campaignId && record.status === 'complete');
  if (mine.length === 0) return null;
  const parties = [...new Set(mine.flatMap(({ id }) => partiesOf(id, memberships, true)))];
  let whole = true;
  const [response, sheets] = await Promise.all([
    fetchInventory(
      campaignId,
      mine.map(({ id }) => id),
      parties,
    ),
    loadCharacterSheets({ campaignId, keys, identity, sources, own: mine, shared: [], onGap: (gap) => (whole = whole && gap !== 'content') }),
  ]);
  return {
    opened: await openInventory(campaignId, response, { kind: 'owner', identity }),
    settings,
    cards: new Map<string, HolderCard>(),
    count: {
      ids: [...parties.map(partyHolder), ...mine.map(({ id }) => id)],
      characters: new Set(mine.map(({ id }) => id)),
      equipment: new Map(whole ? [...sheets].map(([id, { sheet }]) => [id, sheet.equipment] as const) : []),
    },
  };
}

/** Null for members without a character of their own: there is nothing of theirs to count */
export async function loadQuestHoldings(input: HoldingsInput): Promise<QuestHoldings | null> {
  const keys = await ensureCampaignKeys(input.campaignId, input.identity);
  const loaded = input.isDm ? await loadAll(input, keys) : await loadOwn(input, keys);
  if (!loaded) return null;
  const { opened, settings, count } = loaded;
  return {
    ...countHolders({ ...settings, ...count, entries: opened.entries, unreadable: opened.unreadableHolders }),
    cards: loaded.cards,
    soldTo: (ref) => lastSale(opened.entries, ref, settings.book, settings.conditions),
    ordered: new Map(count.ids.map((id) => [id, orderedItems(opened.entries, id, settings.book)])),
  };
}

const partyIdOf = (holder: string): string | null => (holder.startsWith(partyHolder('')) ? holder.slice(partyHolder('').length) : null);

/** DM roles: takes what is handed over out of the inventories, counted once more right before. Returns what left and what was missing */
export async function handOverItems(input: HoldingsInput, lines: readonly HandOverLine[], contractors: QuestPayload['contractors']): Promise<HandedOver[]> {
  const keys = await ensureCampaignKeys(input.campaignId, input.identity);
  const plan = async () => {
    const { opened, settings, count, memberships } = await loadAll(input, keys);
    const all = countHolders({ ...settings, ...count, entries: opened.entries, unreadable: opened.unreadableHolders }).holders;
    const taken = handOver(lines, contractorsFirst(all, contractorHolders({ contractors }, memberships))).map(({ holder }) => holder);
    if (taken.length === 0) return null;
    // Only an answer about named holders brings the keys to seal for and the state of the chests, so it is what counts
    const parties = taken.flatMap((holder) => partyIdOf(holder) ?? []);
    const characters = taken.filter((holder) => partyIdOf(holder) === null);
    const response = await fetchInventory(input.campaignId, characters, parties);
    const now = await openInventory(input.campaignId, response, { kind: 'dm', keys });
    const { holders } = countHolders({ ...settings, ...count, ids: taken, entries: now.entries, unreadable: now.unreadableHolders });
    const drafts = handOver(lines, holders).map(({ holder, reason, items }): ChangeDraft => {
      const partyId = partyIdOf(holder);
      return { id: uuidV7(), ...(partyId === null ? { characterId: holder } : { partyId }), coins: {}, items, reason };
    });
    return drafts.length > 0 ? { response, drafts } : null;
  };
  const first = await plan();
  let gone: readonly ChangeDraft[] = [];
  if (first)
    await sendOnTop(
      first,
      async ({ response, drafts }) => {
        await recordInventoryChanges(input.campaignId, keys, input.identity, response, drafts, uuidV7());
        gone = drafts;
      },
      plan,
    );
  return handedOver(lines, gone);
}
