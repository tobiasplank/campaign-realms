/**
 * What is known about a character a decision is about, when its card can't be
 * opened. While the list is missing the page can't tell whom it means, and
 * loading it again helps. A single damaged card stays closed for good: then
 * the player it belongs to, whom the server names, is enough to decide.
 */
import type { CampaignCharacterRecord } from '../characters/wire';

export type NameState = 'named' | 'unread' | 'nobody' | { player: string };

/** `names`: null when they could not be loaded */
export function nameStateOf(id: string, names: { has: (id: string) => boolean } | null, records: readonly Pick<CampaignCharacterRecord, 'id' | 'owner'>[]): NameState {
  if (names?.has(id)) return 'named';
  const record = names ? records.find((entry) => entry.id === id) : undefined;
  if (!record) return 'unread';
  return record.owner.name ? { player: record.owner.name } : 'nobody';
}

export const mayAccept = (state: NameState): boolean => state !== 'unread' && state !== 'nobody';
