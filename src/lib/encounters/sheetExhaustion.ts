/**
 * The Exhaustion of player characters as their sheets have it now (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 3). DM roles read it when they set up a pursuit: the sheets of the page
 * were opened earlier, and a level gained since lowers the Speed.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchCampaignRecords } from '../characters/client';
import { openGrantedSection } from '../characters/sharing';

/** Levels by character id; a character whose play state can't be opened is left out */
export async function loadSheetExhaustion(campaignId: string, keys: CampaignKeys, characterIds: readonly string[]): Promise<Map<string, number>> {
  const levels = new Map<string, number>();
  if (characterIds.length === 0) return levels;
  const records = (await fetchCampaignRecords(campaignId)).filter((record) => characterIds.includes(record.id));
  await Promise.all(
    records.map(async (record) => {
      // No play state yet: nothing has happened to the character
      if (!record.sections.state) return void levels.set(record.id, 0);
      const play = await openGrantedSection(record.id, 'state', record.sections.state, record.owner.signingKeys, keys).catch(() => null);
      if (play?.ok) levels.set(record.id, play.value.exhaustion ?? 0);
    }),
  );
  return levels;
}
