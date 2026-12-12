/**
 * What one character knows (phase D2). A player reads everything any of
 * their characters may see; this view narrows the wiki to one character:
 * entries and passages whose audience names the character or one of its
 * parties (active memberships), plus everything shared with all members.
 * Purely a view in the browser; keys and rows stay the same.
 */
import type { UnlockRecipientsResponse } from '../campaignContent/unlocks';
import { DM_ONLY, parseAudience } from './audience';
import { withFragments, type OpenWikiItem } from './store';

/** Audience tokens that reach a character: itself and its active parties */
export function characterReach(characterId: string, memberships: UnlockRecipientsResponse['memberships']): { character: string; parties: Set<string> } {
  return { character: characterId, parties: new Set(memberships.filter((row) => row.status === 'active' && row.characterId === characterId).map((row) => row.partyId)) };
}

export function reaches(audience: string, reach: ReturnType<typeof characterReach>): boolean {
  if (audience === DM_ONLY) return false;
  const { parties, characters } = parseAudience(audience);
  return characters.includes(reach.character) || parties.some((party) => reach.parties.has(party));
}

/** The wiki as one character knows it */
export function knowledgeOf(items: readonly OpenWikiItem[], reach: ReturnType<typeof characterReach>): OpenWikiItem[] {
  return items.flatMap((item) => {
    if (item.stored.audience && !reaches(item.stored.audience, reach)) return [];
    const fragments = item.fragments.filter((fragment) => reaches(fragment.payload.audience, reach));
    return [fragments.length === item.fragments.length ? item : withFragments(item, fragments)];
  });
}
