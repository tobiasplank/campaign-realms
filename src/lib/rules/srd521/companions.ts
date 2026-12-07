/**
 * Companions of a character (plan sheet tabs, section 6): creatures the
 * character owns, such as a riding horse or a dog. The list is part of the
 * `sheet` section, so adding, renaming or removing a companion goes through
 * the DM approval like every other change of the sheet. A DM assigns a
 * companion with a proposal the player accepts (proposals.ts).
 *
 * A companion names a stat block (`srd:monster:<slug>`) and carries its own
 * name. Hit points, conditions and notes at the table live in the play
 * state (src/lib/play/companions.ts).
 */
import { parseContentRef, srdRef } from '../../srd/content.ts';

export interface Companion {
  /** Stable id, the key of the companion's play state */
  id: string;
  /** Stat block: `srd:monster:<slug>` */
  creature: string;
  /** The name the player gives it */
  name: string;
}

export const COMPANION_LIMITS = { count: 10, name: 80 } as const;

const ID = /^[a-z0-9]{1,24}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

export const isCompanionId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

/** A stat block a companion may name: an SRD monster */
export function isCompanionCreature(value: unknown): value is string {
  const ref = parseContentRef(value);
  return ref !== null && ref.source === 'srd' && ref.kind === 'monster';
}

export const srdMonsterRef = (slug: string): string => srdRef('monster', slug);

/** Slug of the SRD monster a companion names */
export function creatureSlug(creature: string): string | null {
  const ref = parseContentRef(creature);
  return ref?.source === 'srd' && ref.kind === 'monster' ? ref.slug : null;
}

/** A companion name: one line, not empty */
export const isCompanionName = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= COMPANION_LIMITS.name && !CONTROL.test(value);

export const newCompanionId = (): string => Math.random().toString(36).slice(2, 12) || 'companion';

/** Strict parser of the companion list in the decrypted sheet; null when malformed */
export function parseCompanions(value: unknown): Companion[] | null {
  if (!Array.isArray(value) || value.length > COMPANION_LIMITS.count) return null;
  const ids = new Set<string>();
  const result: Companion[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
    const record = entry as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length !== 3 || !['id', 'creature', 'name'].every((key) => Object.hasOwn(record, key))) return null;
    if (!isCompanionId(record.id) || ids.has(record.id) || !isCompanionCreature(record.creature) || !isCompanionName(record.name)) return null;
    ids.add(record.id);
    result.push({ id: record.id, creature: record.creature, name: record.name });
  }
  return result;
}

/** The list with a new companion; unchanged when the list is full or the input invalid */
export function addCompanion(list: readonly Companion[], creature: string, name: string, id: string = newCompanionId()): Companion[] {
  const trimmed = name.trim();
  if (list.length >= COMPANION_LIMITS.count || !isCompanionCreature(creature) || !isCompanionName(trimmed) || !isCompanionId(id) || list.some((entry) => entry.id === id)) {
    return [...list];
  }
  return [...list, { id, creature, name: trimmed }];
}

export function renameCompanion(list: readonly Companion[], id: string, name: string): Companion[] {
  const trimmed = name.trim();
  if (!isCompanionName(trimmed)) return [...list];
  return list.map((entry) => (entry.id === id ? { ...entry, name: trimmed } : entry));
}

export function removeCompanion(list: readonly Companion[], id: string): Companion[] {
  return list.filter((entry) => entry.id !== id);
}
