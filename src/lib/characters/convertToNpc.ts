/**
 * A DM role turns an own character of the campaign into an NPC, for good
 * (plan 20261221_plan_next_stage/04, FB-18).
 *
 * The browser seals every section with a new key for the DM key only: the
 * members who could read the card, and everyone the player character had
 * granted something to, can't open the NPC until a DM role reveals it. The
 * row stays the same, so inventory, parties, quests and the log keep
 * pointing at it.
 */
import { wasRefused } from '../api/refused';
import { arr, looseObject, narrowed, nullable, obj, str, type Parser } from '../api/wire';
import { generateRawAesKey } from '../crypto/aes';
import { CHARACTER_SECTIONS, sealSection, type CharacterSectionName } from '../crypto/characterSections';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { closedFights, withoutFights } from '../encounters/markers';
import { emptyPlayState } from '../play/state';
import { SECTION_VERSION, STORY_FIELDS, type CharacterCardSection, type CharacterStorySection } from '../rules/srd521/parse';
import { CharacterApiError, copyPortraitOrRetry, deletePortrait, openOwnSection, recordRevision, request, wrapForCampaign, type SectionValues } from './client';
import { toNpcBlockReason, type AbsentFight, type NpcBlocker } from './npcBlockers';
import type { CharacterRecord } from './wire';

export interface NpcCheck {
  blockers: NpcBlocker[];
  /** Open fights: they block until the browser has read who takes part (`npcFights.ts`) */
  untracked: string[];
}

const blockersWire = looseObject({ blockers: arr(obj({ reason: narrowed(toNpcBlockReason), refId: nullable(str) })), untracked: arr(str) }) satisfies Parser<NpcCheck>;

/** What still stands in the way; empty when the character can become an NPC */
export async function fetchNpcBlockers(characterId: string): Promise<NpcCheck> {
  const { blockers, untracked } = await request(`/api/characters/${characterId}/npc`, { method: 'GET' }, blockersWire);
  return { blockers, untracked };
}

const emptyStory = (): CharacterStorySection => ({
  version: SECTION_VERSION,
  fields: { appearance: '', personality: '', ideals: '', bonds: '', flaws: '', backstory: '', secrets: '' } satisfies Record<(typeof STORY_FIELDS)[number], string>,
});

type Sections = { [S in CharacterSectionName]: { value: SectionValues[S]; revision: number } };

/** Every section as the NPC keeps it; a story or play state that was never stored starts empty */
async function npcSections(record: CharacterRecord, identity: Identity): Promise<Sections> {
  const [card, sheet, story, state] = await Promise.all([
    openOwnSection(record.id, 'card', record.sections.card, identity),
    openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
    openOwnSection(record.id, 'story', record.sections.story, identity),
    openOwnSection(record.id, 'state', record.sections.state, identity),
  ]);
  if (!card.ok || !sheet.ok || (!story.ok && story.reason !== 'missing') || (!state.ok && state.reason !== 'missing')) throw new CharacterApiError(422, 'damaged');
  return {
    card: { value: card.value, revision: card.handle.revision },
    sheet: { value: sheet.value, revision: sheet.handle.revision },
    story: story.ok ? { value: story.value, revision: story.handle.revision } : { value: emptyStory(), revision: 0 },
    // No fight of the player character counts again for the NPC (every one is taken over by now), and its damage counts on the NPC's own sheet
    state: state.ok ? { value: { ...withoutFights(state.value, closedFights(state.value, new Set())), trackers: undefined }, revision: state.handle.revision } : { value: emptyPlayState(), revision: 0 },
  };
}

/** Copies whose conversion got no answer: the NPC may use them already, and a second try takes them instead of copying again */
const unsureCopies = new Map<string, { path: string; key: string }>();
const copyKey = (characterId: string, portrait: string) => `${characterId}/${portrait}`;

/** The portrait as a file of the campaign, so members see it once the NPC is revealed; where no copy is possible the old file stays, which only its owner sees */
async function withCampaignPortrait(characterId: string, card: CharacterCardSection, campaignId: string): Promise<{ card: CharacterCardSection; copied: { path: string; key: string } | null }> {
  if (!card.portrait) return { card, copied: null };
  const copy = unsureCopies.get(copyKey(characterId, card.portrait.path)) ?? (await copyPortraitOrRetry(card.portrait, campaignId));
  if (!copy) return { card, copied: null };
  const { shared: _shared, ...look } = card.portrait;
  return { card: { ...card, portrait: { ...look, ...copy } }, copied: copy };
}

/**
 * `record` must carry every stored section as it is now (`fetchOwnCharacter`).
 * `absent` names open fights the character takes no part in.
 * Returns the public id, which stays the same.
 */
export async function convertToNpc(record: CharacterRecord, identity: Identity, campaign: CampaignKeys, absent: readonly AbsentFight[] = []): Promise<string> {
  if (!record.campaignId || record.campaignId !== campaign.campaignId) throw new CharacterApiError(409, 'not assigned');
  const keyVersion = record.keyVersion + 1;
  const values = await npcSections(record, identity);
  const oldPortrait = values.card.value.portrait?.path ?? null;
  const { card, copied } = await withCampaignPortrait(record.id, values.card.value, campaign.campaignId);
  values.card.value = card;
  const copyId = copyKey(record.id, oldPortrait ?? '');
  let publicId: string;
  let sent = false;
  try {
    const sealed = await Promise.all(
      CHARACTER_SECTIONS.map(async (section) => {
        const key = generateRawAesKey();
        const revision = values[section].revision + 1;
        const envelope = await sealSection(key, { characterId: record.id, section, keyVersion, revision }, values[section].value, identity.signingKeys);
        return { section, envelope, grant: { section, ...(await wrapForCampaign(key, record.id, section, keyVersion, 'campaign_gm', campaign)) } };
      }),
    );
    const body = { sections: sealed.map(({ section, envelope }) => ({ section, envelope })), grants: sealed.map(({ grant }) => grant), ...(absent.length > 0 ? { absent } : {}) };
    sent = true;
    ({ publicId } = await request(`/api/characters/${record.id}/npc`, { method: 'POST', body: JSON.stringify(body) }, looseObject({ publicId: str })));
    for (const { section, envelope } of sealed) recordRevision(record.id, section, envelope.revision);
  } catch (err) {
    const refused = !sent || wasRefused(err);
    // Without a clear no the NPC may be stored and name the copy
    if (copied && !refused) unsureCopies.set(copyId, copied);
    // Refused after an unsure try: that one may have made the NPC, with this very file
    else if (copied && !unsureCopies.has(copyId)) await deletePortrait(copied.path);
    throw err;
  }
  unsureCopies.delete(copyId);
  if (copied && oldPortrait) await deletePortrait(oldPortrait);
  return publicId;
}
