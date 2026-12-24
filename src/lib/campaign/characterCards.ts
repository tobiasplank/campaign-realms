/**
 * Cards of a campaign's characters (name and level), opened with the
 * campaign key. Every member may open them; the log and the dashboard use
 * them to name characters.
 */
import type { PortraitRef } from '../rules/srd521/parse';
import type { Identity } from '../crypto/identity';
import { openGrantedSection } from '../characters/sharing';
import type { CampaignCharacterRecord } from '../characters/wire';
import { shared } from '../api/shared';
import { ensureCampaignKeys, type CampaignKeys } from './keys';

export interface CardSummary {
  name: string;
  level: number;
  classLabel: string;
  portrait: PortraitRef | null;
  /** Painted species portrait shown without an own portrait */
  art?: string;
}

/** What the wraps of a card depend on */
const RECORD_TABLES = ['characters', 'character_key_grants', 'campaign_keys', 'campaign_members'] as const;

/** The card's wraps were made for campaign keys older than the ones held now */
function outdatedWraps(record: CampaignCharacterRecord, keys: CampaignKeys): boolean {
  const grants = record.sections.card?.grants ?? [];
  const held = { campaign: keys.keys.campaign?.version ?? 0, campaign_gm: keys.dmKeypair ? keys.state.versions.dm : 0 };
  return grants.some((grant) => grant.campaignKeyVersion < held[grant.recipientKind]);
}

/** Opens the cards into `cards`; answers the records whose cards stayed closed */
async function openInto(cards: Map<string, CardSummary>, records: readonly CampaignCharacterRecord[], keys: CampaignKeys): Promise<CampaignCharacterRecord[]> {
  const closed: CampaignCharacterRecord[] = [];
  await Promise.all(
    records.map(async (record) => {
      const card = await openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys).catch(() => null);
      if (!card?.ok) closed.push(record);
      else if (card.value.name) cards.set(record.id, { name: card.value.name, level: card.value.level, classLabel: card.value.classLabel, portrait: card.value.portrait ?? null, ...(card.value.art ? { art: card.value.art } : {}) });
    }),
  );
  return closed;
}

/**
 * The page's records come from the server before this browser renews the keys
 * (a member left): their wraps then fit the old keys only. Such cards are
 * loaded once more, all callers of the page together.
 */
export async function openCharacterCards(campaignId: string, records: readonly CampaignCharacterRecord[], identity: Identity): Promise<Map<string, CardSummary>> {
  const cards = new Map<string, CardSummary>();
  if (records.length === 0) return cards;
  const keys = await ensureCampaignKeys(campaignId, identity);
  const outdated = new Set((await openInto(cards, records, keys)).filter((record) => outdatedWraps(record, keys)).map((record) => record.id));
  if (outdated.size === 0) return cards;
  try {
    const { fetchCampaignRecords } = await import('../characters/client');
    const fresh = await shared(`character-records:${campaignId}`, { campaignId, tables: RECORD_TABLES }, () => fetchCampaignRecords(campaignId));
    await openInto(cards, fresh.filter((record) => outdated.has(record.id)), keys);
  } catch (err) {
    // The other names still show
    console.error('[characters] Loading cards after a key change failed:', err);
  }
  return cards;
}

/** Names only, for lists that show no level */
export async function characterNames(campaignId: string, records: readonly CampaignCharacterRecord[], identity: Identity): Promise<Map<string, string>> {
  const cards = await openCharacterCards(campaignId, records, identity);
  return new Map([...cards].map(([id, card]) => [id, card.name]));
}
