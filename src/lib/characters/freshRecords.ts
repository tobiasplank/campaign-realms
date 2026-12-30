/**
 * Own and shared characters as a page holds them, against what the server
 * holds now: an open page takes over new revisions of card, sheet and story
 * in place, without loading again (src/components/character/LiveEdit.tsx).
 */
import type { CharacterRecord } from './wire';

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

/** The list with every newer record in its place; the same list when there is none */
export function freshRecords<T extends Versioned>(held: T[], loaded: readonly T[]): T[] {
  const byId = new Map(loaded.map((record) => [record.id, record]));
  const next = held.map((record) => fresher(record, byId.get(record.id)));
  return next.some((record, index) => record !== held[index]) ? next : held;
}
