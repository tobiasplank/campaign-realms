/**
 * Keys of unlocked character options (plan section 7.9, phase 10b).
 *
 * Content unlocked for all characters is 'party' content (campaign key).
 * Content unlocked for parties or single characters is 'selected' content:
 * its key goes to the DM key and to the players of the characters in scope.
 * When the scope or a party changes, a DM client re-encrypts the content
 * with the right visibility and recipients. Removing a recipient always
 * means a new content key, so a player who left a party can't read later
 * revisions.
 *
 * 'selected' content exists only through unlocks: once its unlock is turned
 * off, it goes back to DM roles ('gm') with a new key. That also clears
 * `rekey_required`, which the server sets on 'selected' content when a
 * member with a key leaves (phase 10e).
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { saveCampaignContent, type ContentRecipient } from './client';
import { leavesAlone } from './runs';
import { LIBRARY_CONTENT } from './kinds';
import { keyTrust } from '../crypto/keyTrust';
import { loadCampaignLibrary, saveWithRetry, type CampaignLibrary } from './library';
import type { RulesetManifest } from './payload';
import { isCharacterOptionKind, unlockRecipients, unlockVisibility } from './characterContent';
import { parseContentRef } from '../srd/content';
import { fetchWire } from '../api/client';
import { arr, looseObject, obj, str, type Parser } from '../api/wire';

/** Response of GET /api/campaigns/<id>/unlock-recipients (DM roles) */
export interface UnlockRecipientsResponse {
  characters: { characterId: string; ownerId: string }[];
  memberships: { partyId: string; characterId: string; status: string }[];
  publicKeys: { userId: string; publicKeys: { x25519PublicKey: string; mlkemPublicKey: string } }[];
}

export interface UnlockChange {
  id: string;
  visibility: 'party' | 'selected' | 'gm';
  recipients: string[];
}

const recipientsWire: Parser<UnlockRecipientsResponse> = looseObject({
  characters: arr(obj({ characterId: str, ownerId: str })),
  memberships: arr(obj({ partyId: str, characterId: str, status: str })),
  publicKeys: arr(obj({ userId: str, publicKeys: obj({ x25519PublicKey: str, mlkemPublicKey: str }) })),
});

export function fetchUnlockRecipients(campaignId: string): Promise<UnlockRecipientsResponse> {
  return fetchWire(`/api/campaigns/${campaignId}/unlock-recipients`, undefined, recipientsWire, (status, message) => new Error(message ?? String(status)), { requireSuccess: true });
}

const sameSet = (a: readonly string[], b: ReadonlySet<string>) => a.length === b.size && a.every((value) => b.has(value));

/** Shown to players, or taken from them by a run, only because of an unlock */
const leftOver = (entry: CampaignLibrary['entries'][number]): boolean => entry.visibility === 'selected' || entry.handle.withheld === true;

/** Unlocked entries whose visibility or recipients don't match their rule (pure) */
export function planUnlockChanges(entries: CampaignLibrary['entries'], manifest: RulesetManifest, recipients: UnlockRecipientsResponse): UnlockChange[] {
  const changes: UnlockChange[] = [];
  for (const [id, rule] of Object.entries(manifest.characterOptions)) {
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry || !isCharacterOptionKind(entry.kind)) continue;
    // Variants take their original's place for everyone; they are not unlocked per character
    if (parseContentRef(entry.payload.lineageId)?.source === 'srd') continue;
    const visibility = unlockVisibility(rule);
    const required = unlockRecipients(rule, recipients.characters, recipients.memberships);
    const stale = entry.visibility !== visibility || (visibility === 'selected' && !sameSet(entry.recipients, required)) || entry.rekeyRequired;
    if (stale) changes.push({ id, visibility, recipients: [...required].sort() });
  }
  for (const entry of entries) {
    if (!leftOver(entry) || manifest.characterOptions[entry.id]) continue;
    changes.push({ id: entry.id, visibility: 'gm', recipients: [] });
  }
  return changes;
}

/** Re-encrypts the planned entries; returns how many were stored */
export async function applyUnlockChanges(
  campaignId: string,
  library: CampaignLibrary,
  changes: readonly UnlockChange[],
  publicKeys: UnlockRecipientsResponse['publicKeys'],
  keys: CampaignKeys,
  identity: Identity,
): Promise<number> {
  const keysByUser = new Map(publicKeys.map((row) => [row.userId, row.publicKeys]));
  let stored = 0;
  for (const change of changes) {
    const entry = library.entries.find((candidate) => candidate.id === change.id);
    if (!entry) continue;
    // Players without encryption keys can't receive a copy yet; the next run adds them
    const recipients: ContentRecipient[] = change.recipients.flatMap((userId) => {
      const found = keysByUser.get(userId);
      return found ? [{ userId, publicKeys: found }] : [];
    });
    // The manifest says who receives it: one nobody stands for takes entries away, but hands none out
    if (await leavesAlone([entry.handle, library.ruleset.handle], entry.handle, { visibility: change.visibility, ...(change.visibility === 'selected' ? { recipients } : {}) })) continue;
    await saveWithRetry(() =>
      saveCampaignContent(
        LIBRARY_CONTENT,
        {
          campaignId,
          kind: entry.kind,
          visibility: change.visibility,
          payload: entry.payload,
          previous: entry.handle,
          rekey: true,
          ...(change.visibility === 'selected' ? { recipients } : {}),
        },
        keys,
        identity,
      ),
    );
    stored += 1;
  }
  return stored;
}

/** Loads library and recipients and brings every unlocked entry in line (DM roles) */
export async function reconcileUnlocks(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const library = await loadCampaignLibrary(campaignId, keys, identity, { toRead: true });
  const leftovers = library.entries.some((entry) => leftOver(entry) && !library.ruleset.manifest.characterOptions[entry.id]);
  if (Object.keys(library.ruleset.manifest.characterOptions).length === 0 && !leftovers) return 0;
  const recipients = await fetchUnlockRecipients(campaignId);
  const changes = planUnlockChanges(library.entries, library.ruleset.manifest, recipients);
  if (changes.length === 0) return 0;
  // Players whose public keys changed since this browser pinned them count as players without keys.
  const { trusted } = keyTrust(identity.userId).screen(recipients.publicKeys);
  return applyUnlockChanges(campaignId, library, changes, trusted, keys, identity);
}
