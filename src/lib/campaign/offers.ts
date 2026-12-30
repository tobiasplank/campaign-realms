/**
 * What other members offer the reader's own characters and what waits for an
 * answer: trades, gifts, repairs. The server lists them by plain ids
 * (offersServer.ts); who offers is named here, in the browser. Shown on
 * every page of the campaign (components/campaign/workspace/OwnOffers.tsx).
 */
import { fetchWire } from '../api/client';
import { arr, bool, looseObject, nullable, obj, oneOf, str, type Parser } from '../api/wire';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from './keys';

export const OFFER_KINDS = ['trade', 'gift', 'repair'] as const;

export interface WaitingOffer {
  id: string;
  kind: (typeof OFFER_KINDS)[number];
  /** Changes with every new state of a trade: a closed hint counts for the state it was about */
  state: string;
  /** The own character it is for */
  characterId: string;
  publicId: string;
  /** The other side of a trade; what the server can't read is null */
  partnerId: string | null;
  /** The reader's side opened the trade, and the other side answered */
  own: boolean;
}

const offerWire: Parser<WaitingOffer> = obj({ id: str, kind: oneOf(OFFER_KINDS), state: str, characterId: str, publicId: str, partnerId: nullable(str), own: bool });

export async function fetchWaitingOffers(campaignId: string): Promise<WaitingOffer[]> {
  return (await fetchWire(`/api/campaigns/${campaignId}/offers`, undefined, looseObject({ offers: arr(offerWire) }), (status) => new Error(`offers request failed (${status})`), { requireSuccess: true })).offers;
}

export interface NamedOffer extends WaitingOffer {
  /** Null while the name can't be read: a name never holds back an offer */
  partner: string | null;
  /** The own character's name */
  character: string | null;
}

const orNone = <T>(what: string, load: Promise<T>, none: T): Promise<T> =>
  load.catch((err: unknown) => {
    console.warn(`[offers] ${what} failed:`, err instanceof Error ? err.name : 'unknown');
    return none;
  });

/** Names both sides. Gifts and repairs name their giver only inside, readable with the member's keys */
export async function nameOffers(campaignId: string, offers: readonly WaitingOffer[], keys: CampaignKeys, identity: Identity): Promise<NamedOffer[]> {
  if (offers.length === 0) return [];
  const [{ fetchCampaignRecords }, { characterNames }] = await Promise.all([import('../characters/client'), import('./characterCards')]);
  const names = await orNone('Reading the names', fetchCampaignRecords(campaignId).then((records) => characterNames(campaignId, records, identity)), new Map<string, string>());
  const giver = offers.some(({ kind }) => kind === 'gift') ? await orNone('Reading the gifts', giftGivers(campaignId, offers, identity), new Map<string, string>()) : new Map<string, string>();
  const caster = offers.some(({ kind }) => kind === 'repair') ? await orNone('Reading the repairs', repairCasters(campaignId, keys), new Map<string, string>()) : new Map<string, string>();
  const partners = offers.map((offer) => offer.partnerId ?? giver.get(offer.id) ?? null);
  const npcs = new Set(partners.filter((id) => id !== null && !names.has(id)));
  if (npcs.size > 0) for (const [id, name] of await orNone('Reading the NPCs', npcNames(campaignId, npcs, keys, identity), new Map<string, string>())) names.set(id, name);
  return offers.map((offer, index) => {
    const id = partners[index];
    return { ...offer, partner: caster.get(offer.id) ?? (id ? (names.get(id) ?? null) : null), character: names.get(offer.characterId) ?? null };
  });
}

/** Names of those NPCs whose card the reader may open */
async function npcNames(campaignId: string, ids: ReadonlySet<string | null>, keys: CampaignKeys, identity: Identity): Promise<Map<string, string>> {
  const { fetchNpcs, openNpcSection } = await import('../npcs/client');
  const list = await fetchNpcs(campaignId);
  const names = new Map<string, string>();
  for (const record of list.records.filter(({ id }) => ids.has(id))) {
    const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
    if (card?.ok && card.value.name) names.set(record.id, card.value.name);
  }
  return names;
}

/** The giving character of each gift, by the entry that waits */
async function giftGivers(campaignId: string, offers: readonly WaitingOffer[], identity: Identity): Promise<Map<string, string>> {
  const [{ fetchInventory, openInventory }, { tradePartner }] = await Promise.all([import('./inventoryStore'), import('./inventory')]);
  const gifts = new Set(offers.filter(({ kind }) => kind === 'gift').map(({ id }) => id));
  const characterIds = [...new Set(offers.filter(({ kind }) => kind === 'gift').map(({ characterId }) => characterId))];
  const { entries } = await openInventory(campaignId, await fetchInventory(campaignId, characterIds), { kind: 'owner', identity });
  return new Map(
    entries.flatMap(({ entry, change }) => {
      const partner = gifts.has(entry.id) ? tradePartner(change) : null;
      return partner ? [[entry.id, partner] as const] : [];
    }),
  );
}

/** The casting character's name of each repair offer */
async function repairCasters(campaignId: string, keys: CampaignKeys): Promise<Map<string, string>> {
  const { fetchRepairOffers, openRepairOffer } = await import('../items/repairOffers');
  const key = keys.keys.campaign;
  const casters = new Map<string, string>();
  if (!key) return casters;
  for (const stored of await fetchRepairOffers(campaignId)) {
    const body = await openRepairOffer(key.key, key.version, stored);
    if (body) casters.set(stored.id, body.caster);
  }
  return casters;
}
