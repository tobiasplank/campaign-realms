/**
 * Audiences of wiki entries and secret passages (phase P4): parties and
 * characters, or DM roles only. Parties have no keys of their own, so an
 * audience resolves to the players who own the characters in it; DM roles
 * always read through the DM key.
 */
import type { UnlockRecipientsResponse } from '../campaignContent/unlocks';
import type { ContentRecipient } from '../campaignContent/client';
import type { CampaignContentVisibility } from '../../types/database.types';
import { isAudienceKey } from './doc';

export interface Audience {
  parties: string[];
  characters: string[];
}

export const DM_ONLY = 'gm';

/** Canonical key of an audience; DM only when it is empty */
export function audienceKey(audience: Audience): string {
  const tokens = [...new Set([...audience.parties.map((id) => `p:${id.toLowerCase()}`), ...audience.characters.map((id) => `c:${id.toLowerCase()}`)])].sort();
  return tokens.length > 0 ? tokens.join(' ') : DM_ONLY;
}

export function parseAudience(key: string): Audience {
  const audience: Audience = { parties: [], characters: [] };
  if (!isAudienceKey(key) || key === DM_ONLY) return audience;
  for (const token of key.split(' ')) {
    if (token.startsWith('p:')) audience.parties.push(token.slice(2));
    else audience.characters.push(token.slice(2));
  }
  return audience;
}

/** Players who read an audience: owners of its characters and of the active members of its parties */
export function audienceUsers(key: string, recipients: Pick<UnlockRecipientsResponse, 'characters' | 'memberships'>): Set<string> {
  const { parties, characters } = parseAudience(key);
  const inScope = new Set(characters);
  for (const row of recipients.memberships) if (row.status === 'active' && parties.includes(row.partyId)) inScope.add(row.characterId);
  return new Set(recipients.characters.filter((character) => inScope.has(character.characterId)).map((character) => character.ownerId));
}

/** 'selected' while anyone besides DM roles reads it, 'gm' otherwise */
export const audienceVisibility = (users: ReadonlySet<string>): Extract<CampaignContentVisibility, 'selected' | 'gm'> => (users.size > 0 ? 'selected' : 'gm');

/** Turns users into key recipients; users without (trusted) public keys get theirs on a later run */
export function toRecipients(users: Iterable<string>, publicKeys: UnlockRecipientsResponse['publicKeys']): ContentRecipient[] {
  const byUser = new Map(publicKeys.map((row) => [row.userId, row.publicKeys]));
  return [...users].sort().flatMap((userId) => {
    const keys = byUser.get(userId);
    return keys ? [{ userId, publicKeys: keys }] : [];
  });
}

/** Display name of an audience, e.g. "Night Watch, Mira" */
export function audienceLabel(key: string, names: { parties: ReadonlyMap<string, string>; characters: ReadonlyMap<string, string> }, labels: { dmOnly: string; unknown: string }): string {
  if (key === DM_ONLY) return labels.dmOnly;
  const { parties, characters } = parseAudience(key);
  const parts = [...parties.map((id) => names.parties.get(id) ?? labels.unknown), ...characters.map((id) => names.characters.get(id) ?? labels.unknown)];
  return parts.join(', ');
}
