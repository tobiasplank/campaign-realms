/**
 * Search over quests (redesign, plan 20261230_plan_redesign_foundation.md):
 * every word must stand somewhere in the quest, and the first text that holds
 * one of them tells where, so a hit explains itself. Computed in the browser
 * from what the reader can open; places of secret passages they can't read
 * are no text and are never named.
 */
import { replaceMentions } from '../mentions';
import { resolveVeils } from '../textFragments/fragment';
import { passagesOf } from '../textFragments';
import type { OpenQuest } from '.';

/** Where a quest was found; `text` names the objective or the person */
export interface QuestHit {
  in: 'title' | 'summary' | 'objective' | 'hidden' | 'person' | 'text' | 'reward' | 'note' | 'dmNotes';
  text?: string;
}

/** Names behind the ids of a quest; null for one the reader doesn't know */
export interface QuestNames {
  world: (id: string) => string | null;
  party: (id: string) => string | null;
  character: (id: string) => string | null;
  mention: (ref: string) => string;
  item: (ref: string) => string;
}

const wordsOf = (query: string): string[] => query.toLocaleLowerCase().split(/\s+/).filter(Boolean);

/** The places of a quest a search looks at, the most telling first */
function placesOf({ payload, secret, fragments }: Pick<OpenQuest, 'payload' | 'secret' | 'fragments'>, names: QuestNames): QuestHit[] {
  const { origin, contractors, involved, reward } = payload;
  const persons = [
    origin.worldId && names.world(origin.worldId),
    origin.text,
    ...contractors.parties.map(names.party),
    ...contractors.characters.map(names.character),
    ...involved.map((entry) => (entry.ref?.startsWith('world:') ? names.world(entry.ref.slice(6)) : entry.ref?.startsWith('party:') ? names.party(entry.ref.slice(6)) : null) ?? entry.name),
  ].filter((name): name is string => Boolean(name));
  const text = replaceMentions(resolveVeils(payload.text, passagesOf(fragments), undefined, ''), names.mention);
  return [
    { in: 'title', text: payload.title },
    ...payload.objectives.map((objective) => ({ in: 'objective' as const, text: objective.text })),
    ...persons.map((name) => ({ in: 'person' as const, text: name })),
    { in: 'summary', text: payload.summary },
    { in: 'text', text },
    { in: 'reward', text: [reward.text, ...reward.items.map((item) => names.item(item.ref))].join(' ') },
    { in: 'note', text: payload.endNote ?? '' },
    ...(secret?.payload.objectives ?? []).map((objective) => ({ in: 'hidden' as const, text: objective.text })),
    { in: 'dmNotes', text: secret?.payload.notes ?? '' },
  ];
}

/** Where the words of a search stand in a quest, null when one is missing */
export function findInQuest(quest: Pick<OpenQuest, 'payload' | 'secret' | 'fragments'>, query: string, names: QuestNames): QuestHit | null {
  const words = wordsOf(query);
  if (words.length === 0) return null;
  const places = placesOf(quest, names);
  const lower = places.map((place) => (place.text ?? '').toLocaleLowerCase());
  if (!words.every((word) => lower.some((text) => text.includes(word)))) return null;
  const whole = lower.findIndex((text) => words.every((word) => text.includes(word)));
  const at = places[whole >= 0 ? whole : lower.findIndex((text) => words.some((word) => text.includes(word)))];
  return at.in === 'objective' || at.in === 'hidden' || at.in === 'person' ? at : { in: at.in };
}
