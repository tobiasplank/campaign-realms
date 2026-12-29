/**
 * Own and shared characters as a page holds them, against what the server
 * holds now: an open page takes over new revisions of card, sheet and story
 * in place, without loading again (src/components/character/LiveEdit.tsx).
 */
import type { CharacterRecord, CharacterStatus } from './wire';

const LIVE_SECTIONS = ['card', 'sheet', 'story'] as const;

type Versioned = Pick<CharacterRecord, 'id' | 'keyVersion' | 'campaignId'> & { rekeyRequired?: boolean; sections: Partial<Record<(typeof LIVE_SECTIONS)[number], { envelope: { revision: number } }>> };

/**
 * The newer record, or `held` itself when nothing a view shows changed.
 * With other keys or in another campaign only loading the page helps, so
 * `held` stays then, too.
 */
export function fresher<T extends Versioned>(held: T, loaded: T | null | undefined): T {
  if (!loaded || loaded.id !== held.id || loaded.keyVersion !== held.keyVersion || loaded.campaignId !== held.campaignId || loaded.rekeyRequired !== held.rekeyRequired) return held;
  const revision = (record: T, section: (typeof LIVE_SECTIONS)[number]) => record.sections[section]?.envelope.revision ?? 0;
  if (LIVE_SECTIONS.some((section) => revision(loaded, section) < revision(held, section))) return held;
  return LIVE_SECTIONS.some((section) => revision(loaded, section) > revision(held, section)) ? loaded : held;
}

/**
 * The list with every newer record in its place, and those it lacks and
 * `joins` takes at its end; the same list when there is none. A character that
 * left stays: a running fight still shows it.
 */
export function freshRecords<T extends Versioned>(held: T[], loaded: readonly T[], joins: (record: T) => boolean = () => false): T[] {
  const byId = new Map(loaded.map((record) => [record.id, record]));
  const known = new Set(held.map((record) => record.id));
  const joined = loaded.filter((record) => !known.has(record.id) && joins(record));
  const next = held.map((record) => fresher(record, byId.get(record.id)));
  return joined.length > 0 || next.some((record, index) => record !== held[index]) ? [...next, ...joined] : held;
}

/** What tells a page whether its characters are the newest, without any of their content (`?outline=1`) */
export interface CharacterOutline {
  id: string;
  status: CharacterStatus;
  keyVersion: number;
  /** Revisions of the sections; 0 for one the reader may not see */
  card: number;
  sheet: number;
  state: number;
}

/** Whether loading the characters again brings a page something: a finished character it lacks or a newer card or sheet */
export function outdated(held: readonly Versioned[], outline: readonly CharacterOutline[]): boolean {
  const byId = new Map(held.map((record) => [record.id, record]));
  return outline.some(({ id, status, keyVersion, card, sheet }) => {
    const record = byId.get(id);
    if (!record) return status === 'complete';
    const revision = (section: 'card' | 'sheet') => record.sections[section]?.envelope.revision ?? 0;
    return record.keyVersion === keyVersion && (card > revision('card') || sheet > revision('sheet'));
  });
}
