/**
 * Player characters in the world register (two views, views.ts): their names
 * and pictures, where each is (whereabouts.ts) and the organizations it
 * belongs to. Loads after the register itself, which stands without them.
 */
import type { CampaignKeys } from '../campaign/keys';
import { openCharacterCards } from '../campaign/characterCards';
import { fetchCampaignPlayers } from '../characters/client';
import type { Identity } from '../crypto/identity';
import { fetchWikiRecipients } from '../wiki/store';
import { loadWhereabouts } from './index';
import { loadCharacterTies, type OpenTies } from './tieRows';
import { NO_TIES } from './ties';
import type { WorldCharacter } from './views';
import { placeOfCharacter } from './whereabouts';

export interface OpenWorldCharacter extends WorldCharacter {
  /** Its stored rows, for DM roles who change them */
  rows?: OpenTies;
}

/** Characters whose name can be read; the others stand where names are asked for (cards of the overview) */
export async function loadWorldCharacters(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenWorldCharacter[]> {
  const [{ records }, { whereabouts }, recipients, ties] = await Promise.all([fetchCampaignPlayers(campaignId), loadWhereabouts(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity), loadCharacterTies(campaignId, keys, identity)]);
  const cards = await openCharacterCards(campaignId, records, identity);
  return [...cards].map(([id, { name, portrait, art }]) => {
    const stored = ties.get(id.toLowerCase());
    return { id, name, face: { portrait, art }, placeId: placeOfCharacter(id, whereabouts, recipients.memberships), ties: stored?.ties ?? NO_TIES, ...(stored ? { rows: stored.rows } : {}) };
  });
}
