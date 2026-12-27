/**
 * DM roles: compares the copies of fight events that other DM roles made
 * (eventCopies.ts) with the events themselves, once. A newcomer can't tell
 * a false copy; whoever holds the old key can. Where the two differ, a true
 * copy goes beside the false one, so newcomers see the fight in part instead
 * of believing it, and the DM role hears whose copy it is.
 *
 * Nothing is stored on the server about it: the browser remembers up to where
 * it has compared.
 */
import { arr, bool, int, looseObject, nullable, obj, oneOf, str } from '../api/wire';
import { canonicalJson } from '../catalog/model';
import { loadOlderCampaignKeys, type CampaignKeys } from '../campaign/keys';
import { decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { freeTurn } from '../crypto/turns';
import { CHECKS_PER_REQUEST } from './copyLimits';
import { CopyError, copyOf, requestCopies, storeCopies } from './eventCopies';

const sealed = obj({ keyVersion: int, iv: str, ciphertext: str });
const parseChecks = looseObject({
  checks: arr(obj({ id: str, encounterId: str, seq: int, scope: oneOf(['all', 'gm'] as const), author: nullable(str), settled: bool, copy: sealed, event: sealed })),
});
type Check = ReturnType<typeof parseChecks>['checks'][number];

/** A fight and the DM role whose device stored something else for it; null for an account that is gone */
export interface FalseCopies {
  encounterId: string;
  author: string | null;
  /** The first copy that differs, to tell a case read before from a new one */
  copyId: string;
  /** The storage has no room for the true copy: newcomers believe the false one until it has */
  full: boolean;
}

export interface CheckedCopies {
  /** The next run starts after this copy; stays before one that differs until the DM role has seen it */
  place: string | null;
  /** Where the next run starts once they have; stays before a copy that still has to be put right or compared */
  seen: string | null;
  differing: FalseCopies[];
}

/** What a sealed event says, however it was written down; null when it doesn't open */
const contentOf = async (key: Uint8Array, { ciphertext, iv }: Check['copy']): Promise<string | null> => {
  try {
    return canonicalJson(await decryptCampaignMessage(key, ciphertext, iv));
  } catch {
    return null;
  }
};

/**
 * Compares every copy after `after`, also past one that can't be put right
 * for want of storage. Somebody is named only when both the
 * event and the copy open here and say different things, and newcomers would
 * read that copy now. What this browser can't open says nothing about anyone.
 */
export async function checkCopies(campaignId: string, { keys }: Pick<CampaignKeys, 'keys'>, identity: Identity, after: string | null): Promise<CheckedCopies> {
  const result: CheckedCopies = { place: after, seen: after, differing: [] };
  const found = new Map<string, FalseCopies>();
  let older: ReadonlyMap<string, Uint8Array> | null = null;
  let from = after;
  // Of two copies stored at the same moment the later one may have the lower id: the next run looks again
  let settled = true;
  // The next run starts before the first copy this one could not finish
  let held = false;

  /** Puts a true copy beside the other one; 'unread' when that changes nothing: the fight has ended, or the key changed again */
  const store = async (check: Check, eventKey: Uint8Array, current: { version: number; key: Uint8Array }): Promise<'stored' | 'unread' | 'full'> => {
    const own = await copyOf({ seq: check.seq, ...check.event }, eventKey, current.key);
    // A mark would say that the event can't be opened, and it can
    if (own.ciphertext === null) return 'unread';
    try {
      await storeCopies(campaignId, check.encounterId, check.scope, current.version, [own]);
      return 'stored';
    } catch (err) {
      if (err instanceof CopyError && (err.status === 403 || err.status === 409)) return 'unread';
      if (err instanceof CopyError && err.status === 413) return 'full';
      throw err;
    }
  };

  for (;;) {
    const { checks } = await requestCopies(campaignId, undefined, parseChecks, `?check=1${from ? `&after=${from}` : ''}`);
    if (checks.length > 0) older ??= await loadOlderCampaignKeys(campaignId, identity);
    for (const check of checks) {
      settled &&= check.settled;
      const kind = check.scope === 'all' ? 'campaign' : 'dm';
      const current = keys[kind];
      // Newer than the keys at hand: compared once they are here. An older key that is missing stays away, members only hold those of their own time
      if (!current || check.copy.keyVersion > current.version) held = true;
      const eventKey = check.event.keyVersion === current?.version ? current.key : older?.get(`${kind}:${check.event.keyVersion}`);
      if (current && current.version === check.copy.keyVersion && eventKey) {
        await freeTurn();
        const event = await contentOf(eventKey, check.event);
        const copy = await contentOf(current.key, check.copy);
        if (event !== null && event !== copy) {
          const outcome = await store(check, eventKey, current);
          const full = outcome === 'full';
          if (full) held = true;
          const about = `${check.encounterId}:${check.author}`;
          const known = found.get(about);
          if (outcome !== 'unread' && copy !== null && settled && (!known || (full && !known.full))) {
            found.set(about, { encounterId: check.encounterId, author: check.author, copyId: check.id, full });
          }
        }
      }
      if (settled && !held) {
        result.seen = check.id;
        if (found.size === 0) result.place = check.id;
      }
    }
    const last = checks.at(-1);
    if (!last || checks.length < CHECKS_PER_REQUEST) return { ...result, differing: [...found.values()] };
    from = last.id;
  }
}
