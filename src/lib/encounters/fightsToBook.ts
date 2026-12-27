/**
 * Which fights the browser of a character's owner takes over, and in which
 * order (plan 20261221_plan_next_stage/02_interface_polish.md, phases 3 and 4):
 * paused and ended ones in the order they stopped, because what happened first
 * counts first, then the running one. Fights this browser lacks a key of stay
 * out until the key arrives, and nothing is booked from a copy (`booksFor`).
 */
import type { LoadedEncounter, PausedFight, UnbookedFight } from './client';
import { booksFor } from './pastFights';

export interface FightToBook {
  id: string;
  loaded: LoadedEncounter;
}

export function fightsToBook(characterId: string, { loaded, paused, unbooked }: { loaded: LoadedEncounter; paused: readonly PausedFight[]; unbooked: readonly UnbookedFight[] }): FightToBook[] {
  const stopped = [...paused.map((item) => ({ id: item.id, loaded: item.loaded, at: item.pausedAt })), ...unbooked.map((item) => ({ id: item.id, loaded: item.loaded, at: item.endedAt }))];
  stopped.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return [...stopped.map(({ id, loaded: fight }) => ({ id, loaded: fight })), ...(loaded.encounter ? [{ id: loaded.encounter.id, loaded }] : [])].filter((fight) => booksFor(fight.loaded, characterId));
}
