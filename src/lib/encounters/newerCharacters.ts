/**
 * What an open encounters page lacks of the campaign's characters: a finished
 * or joined one, a newer card or sheet. Asks the outline first, so a hit
 * point stored somewhere costs one small answer. Loaded with the first
 * change signal (src/components/encounters/useLiveCharacters.ts).
 */
import { fetchCampaignRecords, fetchCharacterOutline, fetchOwnCharacters } from '../characters/client';
import { freshRecords, outdated } from '../characters/freshRecords';
import type { CampaignCharacterRecord, CharacterRecord } from '../characters/wire';

export interface PageCharacters {
  records: CampaignCharacterRecord[];
  /** The reader's own characters in this campaign */
  ownRecords: CharacterRecord[];
}

/** Takes the newer characters over into what the page holds then; null when it has them all */
export async function newerCharacters(campaignId: string, userId: string, held: PageCharacters): Promise<((now: PageCharacters) => PageCharacters) | null> {
  if (!outdated(held.records, await fetchCharacterOutline(campaignId))) return null;
  const records = await fetchCampaignRecords(campaignId);
  const ownRecords = records.some(({ owner }) => owner.id === userId) ? await fetchOwnCharacters() : [];
  return (now) => {
    // Drafts never take part, as when the page loads (EncountersPage.astro)
    const next = {
      records: freshRecords(now.records, records, ({ status }) => status === 'complete'),
      ownRecords: freshRecords(now.ownRecords, ownRecords, (record) => record.status === 'complete' && record.campaignId === campaignId),
    };
    return next.records === now.records && next.ownRecords === now.ownRecords ? now : next;
  };
}
