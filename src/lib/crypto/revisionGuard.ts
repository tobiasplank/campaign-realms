/**
 * Rollback protection (plan section 6.4): clients remember the highest
 * revision they have seen per character section and warn when the server
 * delivers an older one. The database enforces `revision = old + 1` on
 * writes; this guard covers reads from a server that replays old rows.
 *
 * Record a revision only after its signature was verified, otherwise a forged
 * envelope could push the counter up and hide genuine revisions. Revisions
 * keep counting across key versions (re-encryption is a new revision).
 */
import type { CharacterSectionName } from './characterSections';

export interface RevisionStore {
  get(key: string): number | null;
  set(key: string, value: number): void;
}

export type RevisionCheck = 'new' | 'current' | 'rollback';

export function memoryRevisionStore(): RevisionStore {
  const values = new Map<string, number>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
  };
}

/** Browser storage; works without it (private mode, blocked storage) by forgetting */
export function localStorageRevisionStore(prefix = 'campaign-realms.revision.'): RevisionStore {
  return {
    get(key) {
      try {
        const value = Number(globalThis.localStorage?.getItem(prefix + key));
        return Number.isInteger(value) && value > 0 ? value : null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        globalThis.localStorage?.setItem(prefix + key, String(value));
      } catch {
        // storage unavailable: protection lasts for this page only
      }
    },
  };
}

export function checkRevision(
  store: RevisionStore,
  characterId: string,
  section: CharacterSectionName,
  revision: number
): RevisionCheck {
  const key = `${characterId}:${section}`;
  const seen = store.get(key);
  if (seen !== null && revision < seen) return 'rollback';
  if (seen === revision) return 'current';
  store.set(key, revision);
  return 'new';
}
