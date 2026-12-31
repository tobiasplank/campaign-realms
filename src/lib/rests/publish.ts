/**
 * What a rest would bring a character, worked out from its sheet and sealed
 * for the group: the owner's browser does it for own characters, a DM role
 * for those it takes along, as far as the sheet is shared with it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchOwnCharacter } from '../characters/client';
import type { CampaignCharacterRecord } from '../characters/wire';
import type { Identity } from '../crypto/identity';
import { loadCharacterSheets, type DerivedSheet } from '../encounters/initiative';
import { emptyPlayState, openedPlayState, playLimits } from '../play/state';
import { loadWizardSources } from '../srd/wizardSources';
import { restGains, type RestGains } from './gains';
import { sealRestGains } from './seal';
import { finishesInTrance } from './take';
import { sendRestAction, type RestPlace } from './wire';

function gainsOf({ sheet, content, revision, build, play }: DerivedSheet): RestGains {
  const limits = playLimits(sheet, content, revision);
  return restGains(openedPlayState(play ?? emptyPlayState(), limits), limits, finishesInTrance(build, content));
}

interface Reader {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
}

/** null when the sheet can't be read in full: wrong numbers are worse than none */
async function ownGains({ campaignId, keys, identity }: Reader, characterId: string): Promise<RestGains | null> {
  const [record, sources] = await Promise.all([fetchOwnCharacter(characterId), loadWizardSources()]);
  if (!record || record.campaignId !== campaignId) return null;
  let complete = true;
  const derived = (await loadCharacterSheets({ campaignId, keys, identity, sources, own: [record], shared: [], onGap: () => (complete = false) })).get(characterId);
  return derived && complete ? gainsOf(derived) : null;
}

/** Without the play state a DM role would show a character as unhurt */
async function sharedGains({ campaignId, keys, identity }: Reader, record: CampaignCharacterRecord): Promise<RestGains | null> {
  if (!record.sections.state) return null;
  let complete = true;
  const derived = (await loadCharacterSheets({ campaignId, keys, identity, sources: await loadWizardSources(), own: [], shared: [record], onGap: () => (complete = false) })).get(record.id);
  return derived?.play && complete ? gainsOf(derived) : null;
}

async function place(reader: Reader, rest: { id: string; terms: number }, characterId: string, where: RestPlace, gains: RestGains | null): Promise<void> {
  await sendRestAction(reader.campaignId, { action: 'place', id: rest.id, characterId, place: where, terms: rest.terms, gains: gains && (await sealRestGains(reader.keys, rest.id, characterId, gains)) });
}

/** The owner is there, or says that they are ready; what it brings is worked out anew each time */
export async function placeOwn(reader: Reader, rest: { id: string; terms: number }, characterId: string, where: 'waiting' | 'ready'): Promise<void> {
  const gains = await ownGains(reader, characterId).catch((err: unknown) => {
    console.error('[rests] Working out what the rest brings failed:', err);
    return null;
  });
  await place(reader, rest, characterId, where, gains);
}

/** A DM role takes a character along or leaves it out */
export async function placeByDm(reader: Reader, rest: { id: string; terms: number }, record: CampaignCharacterRecord, along: boolean): Promise<void> {
  const gains = along
    ? await sharedGains(reader, record).catch((err: unknown) => {
        console.error('[rests] Working out what the rest brings failed:', err);
        return null;
      })
    : null;
  await place(reader, rest, record.id, along ? 'added' : 'out', gains);
}
