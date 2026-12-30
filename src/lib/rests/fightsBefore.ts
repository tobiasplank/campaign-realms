/**
 * Fights that stopped before a rest of the group began and that a sheet has
 * not taken over yet: their damage counts first, otherwise the rest would
 * heal nothing and the character woke up wounded (plan
 * 20261229_plan_shared_rest.md). Loads only when a rest waits.
 */
import type { Identity } from '../crypto/identity';
import { loadRunningEncounter } from '../encounters/client';
import { fightsToBook, type FightToBook } from '../encounters/fightsToBook';
import { loadPastFights, loadPausedEncounters, loadUnbookedEncounters } from '../encounters/pastFights';
import { bookEncounterChanges } from '../encounters/pcSync';
import type { CharacterPlayState, PlayLimits } from '../play/state';

export interface StoppedFights {
  characterId: string;
  fights: { at: number; fight: FightToBook }[];
}

export async function loadStoppedFights(campaignId: string, characterId: string, identity: Identity): Promise<StoppedFights> {
  const loaded = await loadRunningEncounter(campaignId, identity);
  const own = loaded.unbooked.filter((item) => item.characterId === characterId);
  const [paused, unbooked] = await Promise.all([loadPausedEncounters(campaignId, loaded.paused, identity), loadUnbookedEncounters(campaignId, own, identity)]);
  const stoppedAt = new Map([...paused.map((item) => [item.id, item.pausedAt] as const), ...unbooked.map((item) => [item.id, item.endedAt] as const)]);
  const fights = fightsToBook(characterId, { loaded: { ...loaded, encounter: null }, paused, unbooked });
  return { characterId, fights: fights.map((fight) => ({ at: Date.parse(stoppedAt.get(fight.id) ?? ''), fight })) };
}

/**
 * Ends of fights a DM role handed over: it may have done so days after the
 * rest, but what the fight did came before it. Fights the history no longer
 * lists count from when they were handed over
 */
export const fightEnds = async (campaignId: string): Promise<ReadonlyMap<string, number>> => new Map((await loadPastFights(campaignId)).fights.map((fight) => [fight.id, Date.parse(fight.endedAt)]));

/** Books those that stopped before `until`; what the sheet holds already changes nothing */
export function bookStoppedFights(state: CharacterPlayState, limits: PlayLimits, { characterId, fights }: StoppedFights, until: number): CharacterPlayState {
  return fights
    .filter(({ at }) => at <= until)
    .reduce((next, { fight: { id, loaded } }) => bookEncounterChanges(next, limits, id, loaded.events, loaded.authority, characterId).state, state);
}
