/**
 * What an open encounters page lacks of the campaign's characters: a finished
 * or joined one, a newer card or sheet. Asks the outline first, so a hit
 * point stored somewhere costs one small answer. Loaded with the first
 * change signal (src/components/encounters/useLiveCharacters.ts).
 */
import type { CharacterOutline } from '../characters/freshRecords';
import { fetchCampaignRecords, fetchCharacterOutline, fetchOwnCharacters } from '../characters/client';
import { freshRecords, outdated } from '../characters/freshRecords';
import type { CampaignCharacterRecord, CharacterRecord } from '../characters/wire';
import { untilCalm } from '../ui/calm';

export interface PageCharacters {
  records: CampaignCharacterRecord[];
  /** The reader's own characters in this campaign */
  ownRecords: CharacterRecord[];
}

/** What there is now, and what takes the newer characters over into what the page holds then; null when it has them all */
async function newerCharacters(campaignId: string, userId: string, held: PageCharacters): Promise<{ outline: CharacterOutline[]; take: ((now: PageCharacters) => PageCharacters) | null }> {
  const outline = await fetchCharacterOutline(campaignId);
  if (!outdated(held.records, outline)) return { outline, take: null };
  const records = await fetchCampaignRecords(campaignId);
  const ownRecords = records.some(({ owner }) => owner.id === userId) ? await fetchOwnCharacters() : [];
  const take = (now: PageCharacters) => {
    // Drafts never take part, as when the page loads (EncountersPage.astro)
    const next = {
      records: freshRecords(now.records, records, ({ status }) => status === 'complete'),
      ownRecords: freshRecords(now.ownRecords, ownRecords, (record) => record.status === 'complete' && record.campaignId === campaignId),
    };
    return next.records === now.records && next.ownRecords === now.ownRecords ? now : next;
  };
  return { outline, take };
}

export interface CharacterWatch {
  held: () => PageCharacters;
  /** For DM roles: the revisions of all play states, whenever one of them changed */
  onPlays: ((revisions: ReadonlyMap<string, number>) => void) | null;
  onNewer: (next: PageCharacters) => void;
  /** Someone is in the middle of something that ends with the values it was opened with */
  busy: () => boolean;
}

/** After a failure, mostly without network; the last one repeats */
const AGAIN_MS = [2_000, 5_000, 20_000, 60_000, 300_000];

/**
 * Looks what is newer; called again for every change signal. One look at a
 * time: what changes meanwhile, or while the page is busy, is asked for
 * afterwards. What fails is tried again by itself, a new signal tries at once.
 */
export function characterWatch(campaignId: string, userId: string, { held, onPlays, onNewer, busy }: CharacterWatch): () => Promise<void> {
  let looking = false;
  let again = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let plays: ReadonlyMap<string, number> = new Map();
  const look = async (): Promise<void> => {
    clearTimeout(retry);
    again = true;
    if (looking) return;
    looking = true;
    while (again) {
      again = false;
      try {
        const { outline, take } = await newerCharacters(campaignId, userId, held());
        failures = 0;
        if (onPlays && outline.some(({ id, state }) => state !== (plays.get(id) ?? 0))) onPlays((plays = new Map(outline.map(({ id, state }) => [id, state]))));
        if (!take) continue;
        await untilCalm(busy);
        onNewer(take(held()));
      } catch (err) {
        console.error('[encounters] Loading the changed characters failed:', err);
        clearTimeout(retry);
        retry = setTimeout(() => void look(), AGAIN_MS[Math.min(failures++, AGAIN_MS.length - 1)]);
      }
    }
    looking = false;
  };
  return look;
}
