/**
 * Speed and Exhaustion of one character from its sheet (plan
 * 20261227_plan_map_figures.md, section 4.1), derived as on the page of the
 * fight. Brings the rules engine, so it loads only when somebody's turn asks.
 */
import type { CampaignKeys } from '../../campaign/keys';
import { fetchCampaignRecords, fetchOwnCharacter, openOwnSection } from '../../characters/client';
import type { Identity } from '../../crypto/identity';
import { loadCharacterSheets, type SheetGap } from '../../encounters/initiative';
import { loadSheetExhaustion } from '../../encounters/sheetExhaustion';
import { loadWizardSources } from '../../srd/wizardSources';

export interface Pace {
  speed: number;
  exhaustion: number;
}

/** Null when something the number depends on can't be read: no number is better than a wrong one */
export async function loadPace({ campaignId, keys, identity }: { campaignId: string; keys: CampaignKeys; identity: Identity }, character: string, isOwn: boolean): Promise<Pace | null> {
  const gaps: SheetGap[] = [];
  const read = async (own: Parameters<typeof loadCharacterSheets>[0]['own'], shared: Parameters<typeof loadCharacterSheets>[0]['shared']) =>
    (await loadCharacterSheets({ campaignId, keys, identity, sources: await loadWizardSources(), own, shared, onGap: (gap) => gaps.push(gap) })).get(character)?.sheet.speed;
  let speed: number | undefined;
  let exhaustion: number | undefined;
  if (isOwn) {
    const record = await fetchOwnCharacter(character);
    if (!record) return null;
    const play = record.sections.state ? await openOwnSection(character, 'state', record.sections.state, identity).catch(() => null) : null;
    exhaustion = !record.sections.state ? 0 : play?.ok ? (play.value.exhaustion ?? 0) : undefined;
    speed = await read([record], []);
  } else {
    const records = (await fetchCampaignRecords(campaignId)).filter(({ id }) => id === character);
    [speed, exhaustion] = await Promise.all([read([], records), loadSheetExhaustion(campaignId, keys, [character]).then((levels) => levels.get(character))]);
  }
  if (speed !== undefined && exhaustion !== undefined && gaps.length === 0) return { speed, exhaustion };
  console.error('[maps] The Speed of a character is not shown, missing:', [speed === undefined && 'sheet', exhaustion === undefined && 'state', ...gaps].filter(Boolean).join(', '));
  return null;
}
