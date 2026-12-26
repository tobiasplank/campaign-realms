/**
 * Whom the words of a fight call "you" (`[I18N-7]`, plan
 * documentation/20261224_plan_address_you.md): the one character of the
 * reader that ever took part. DM roles read names, and so does whoever has
 * several characters in the fight.
 */
import type { EncounterEvent } from './events';
import type { Authority } from './state';

/** The reader's character as the fight knows it: more than one pid when it left and joined again, none when names say more */
export type FightReader = ReadonlySet<string>;

export const NOBODY: FightReader = new Set();

/** Among the combatants of a report or an ended fight */
export function readerAmong(combatants: Iterable<{ pid: string; characterId?: string }>, own: (characterId: string) => boolean): FightReader {
  const mine = [...combatants].filter((item) => item.characterId !== undefined && own(item.characterId));
  return new Set(mine.map((item) => item.characterId)).size === 1 ? new Set(mine.map((item) => item.pid)) : NOBODY;
}

/** Whether a character of the reader ever joined the fight, as far as this browser reads it */
export const everFought = ({ events, authority }: { events: readonly EncounterEvent[]; authority: Authority }, userId: string): boolean =>
  events.some(({ scope, event }) => scope === 'all' && event.t === 'join' && event.combatants.some((item) => item.characterId !== undefined && authority.owners.get(item.characterId) === userId));

/** Among everyone who ever joined, so the wording stays when a character leaves */
export function fightReader({ events, authority }: { events: readonly EncounterEvent[]; authority: Authority }, userId: string): FightReader {
  if (authority.dmIds.has(userId)) return NOBODY;
  const joined = events.flatMap(({ scope, event }) => (scope === 'all' && event.t === 'join' ? event.combatants : []));
  return readerAmong(joined, (characterId) => authority.owners.get(characterId) === userId);
}
