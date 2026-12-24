/**
 * Cards of a campaign's characters (name and level), opened with the
 * campaign key. Every member may open them; the log and the dashboard use
 * them to name characters.
 */
import type { PortraitRef } from '../rules/srd521/parse';
import type { Identity } from '../crypto/identity';
import { openGrantedSection } from '../characters/sharing';
import type { CampaignCharacterRecord } from '../characters/wire';
import { ensureCampaignKeys } from './keys';

export interface CardSummary {
  name: string;
  level: number;
  classLabel: string;
  portrait: PortraitRef | null;
  /** Painted species portrait shown without an own portrait */
  art?: string;
}

export async function openCharacterCards(campaignId: string, records: readonly CampaignCharacterRecord[], identity: Identity): Promise<Map<string, CardSummary>> {
  const cards = new Map<string, CardSummary>();
  if (records.length === 0) return cards;
  const keys = await ensureCampaignKeys(campaignId, identity);
  const closed: CampaignCharacterRecord[] = [];
  const open = (list: readonly CampaignCharacterRecord[]) =>
    Promise.all(
      list.map(async (record) => {
        const card = await openGrantedSection(record.id, 'card', record.sections.card, record.owner.signingKeys, keys).catch(() => null);
        if (!card?.ok) closed.push(record);
        else if (card.value.name) cards.set(record.id, { name: card.value.name, level: card.value.level, classLabel: card.value.classLabel, portrait: card.value.portrait ?? null, ...(card.value.art ? { art: card.value.art } : {}) });
      }),
    );
  await open(records);
  // The keys may have changed since the page was made. A failure leaves the other names.
  if (closed.length > 0) {
    await import('./outdatedCards')
      .then(async ({ reloadOutdated }) => open(await reloadOutdated(campaignId, closed, keys)))
      .catch((err: unknown) => console.error('[characters] Loading cards after a key change failed:', err));
  }
  return cards;
}

/** Names only, for lists that show no level */
export async function characterNames(campaignId: string, records: readonly CampaignCharacterRecord[], identity: Identity): Promise<Map<string, string>> {
  const cards = await openCharacterCards(campaignId, records, identity);
  return new Map([...cards].map(([id, card]) => [id, card.name]));
}
