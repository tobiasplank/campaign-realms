/** What the campaign's overview shows of a character's sheet; read by Vitals.tsx, which loads late */
import type { CampaignCharacterRecord, CharacterRecord } from '../../../lib/characters/wire';
import { emptyPlayState, type CharacterPlayState } from '../../../lib/play/state';

export interface Vital {
  /** null: not shared with the reader, or closed */
  hp: { current: number; max: number } | null;
  armor: number;
  initiative: number;
  spells: boolean;
}

/** The characters by id, and those whose sheet or play state is there but could not be read */
export interface Vitals {
  read: ReadonlyMap<string, Vital>;
  unread: ReadonlySet<string>;
}

type Stored = Pick<CharacterRecord | CampaignCharacterRecord, 'id' | 'sections'>;

/**
 * The play state the hit points come from. A missing one is never taken for
 * unhurt: only the server knows that a character has none yet (`untouched`).
 */
export function playStateOf(record: Stored, opened: CharacterPlayState | undefined, untouched: readonly string[]): CharacterPlayState | null {
  if (opened) return opened;
  return !record.sections.state && untouched.includes(record.id) ? emptyPlayState() : null;
}

/** Something is stored that should have been readable; what was never shared is no failure */
export const isUnread = (record: Stored, sheetRead: boolean, play: CharacterPlayState | null): boolean => (record.sections.sheet !== undefined && !sheetRead) || (record.sections.state !== undefined && !play);
