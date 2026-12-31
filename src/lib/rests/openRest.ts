/**
 * A rest of the group with its sealed parts opened, as the window shows it
 * (src/components/rests/RestWindow.tsx).
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { parseRestGains, type RestGains } from './gains';
import { parseRestPlan, type RestPlan } from './plan';
import { openRestPart } from './seal';
import type { RestPlace, StoredRest, StoredRestWithCharacters } from './wire';

export interface RestCharacter {
  characterId: string;
  place: RestPlace;
  /** null as long as nobody could work it out */
  gains: RestGains | null;
  /** The sheet holds the rest */
  taken: boolean;
}

export interface OpenRest extends Omit<StoredRest, 'plan'> {
  plan: RestPlan;
  characters: RestCharacter[];
}

/** null when the plan can't be read here (a key this member does not hold yet) */
export async function openRest(keys: CampaignKeys, identity: Identity, stored: StoredRestWithCharacters): Promise<OpenRest | null> {
  const plan = await openRestPart(keys, identity, stored.id, null, stored.plan, parseRestPlan);
  if (!plan) return null;
  const characters = await Promise.all(
    stored.characters.map(async ({ characterId, place, gains, takenAt }): Promise<RestCharacter> => ({
      characterId,
      place,
      gains: gains && (await openRestPart(keys, identity, stored.id, characterId, gains, parseRestGains)),
      taken: takenAt !== null,
    })),
  );
  // The server names whoever changed last at the end; in the window nobody changes places
  characters.sort((a, b) => (a.characterId < b.characterId ? -1 : 1));
  return { id: stored.id, createdBy: stored.createdBy, revision: stored.revision, terms: stored.terms, startedAt: stored.startedAt, plan, characters };
}

/** Who rests: everyone but those a DM role left out */
export const resting = (rest: Pick<OpenRest, 'characters'>): RestCharacter[] => rest.characters.filter(({ place }) => place !== 'out');
