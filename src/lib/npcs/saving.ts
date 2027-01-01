/**
 * Storing NPCs, split from client.ts so pages that only read them load less:
 * new revisions, the grants of the assigned member and of the campaign, and
 * the switch between class levels and a stat block. Every revision 1 brings
 * its key wrapped for the DM key, so every DM role can open and continue it.
 */
import { sealSection, type CharacterSectionName } from '../crypto/characterSections';
import { wrapKeyForController, wrapKeyForDm, wrapKeyWithCampaignKey } from '../crypto/keyWrap';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { CharacterApiError, createdWire, newSectionHandle, recordRevision, request, type SectionHandle, type SectionValues } from '../characters/client';
import { SECTION_VERSION, type CharacterCardSection, type CharacterSheetSection, type CharacterStorySection } from '../rules/srd521/parse';
import { emptyPlayState, parsePlayState } from '../play/state';
import { emptyStatBlockPlay, parseNpcStatBlockPlay, type NpcStatBlockPlay, type NpcStatBlockSheet } from './statBlock';
import type { NpcAction, NpcCombat, NpcGrantWrite, NpcListResponse, NpcRecord } from './wire';
import { npcsUrl, wrapContext, sectionKey, openNpcSectionWith, openNpcSection } from './client';

/** Browsers let requests outlive their page only up to 64 KiB */
const KEPT_BYTES_MAX = 60_000;

/** `kept`: goes on when the page is left, as far as browsers allow */
const post = (campaignId: string, npcId: string, action: NpcAction, kept = false) => {
  const body = JSON.stringify(action);
  return request(`${npcsUrl(campaignId)}/${npcId}`, { method: 'POST', body, ...(kept && body.length <= KEPT_BYTES_MAX ? { keepalive: true } : {}) });
};

/**
 * The handle to store the next revision of a section without reading it:
 * its key and last revision, or a new key when the section doesn't exist.
 * Used when a section changes its kind (class levels and stat block).
 */
async function nextHandle(record: NpcRecord, section: CharacterSectionName, keys: CampaignKeys, identity: Identity): Promise<SectionHandle> {
  const stored = record.sections[section];
  if (!stored) return newSectionHandle(record.keyVersion);
  const key = await sectionKey(record, section, keys, identity);
  if (!key) throw new CharacterApiError(403, 'section key missing');
  return { key, keyVersion: stored.envelope.keyVersion, revision: stored.envelope.revision };
}

function dmTarget(keys: CampaignKeys) {
  const publicKeys = keys.state.dmPublicKeys;
  const version = keys.state.versions.dm;
  if (!publicKeys || !version) throw new CharacterApiError(422, 'campaign keys missing');
  return { publicKeys, version };
}

/** Keys of the assigned member, null when nobody is assigned. Without them nothing is sealed anew: the member would lose the NPC without a word. */
function assignedKeys(record: NpcRecord, list: NpcListResponse) {
  const { controllerId } = record.settings;
  if (!controllerId) return null;
  const publicKeys = list.memberKeys[controllerId];
  if (!publicKeys) throw new CharacterApiError(422, 'member keys missing');
  return { controllerId, publicKeys };
}

/** What an NPC section holds: a character's section, or for NPCs with a stat block its sheet and play state */
export type NpcSectionValue<S extends CharacterSectionName> = S extends 'state'
  ? SectionValues['state'] | NpcStatBlockPlay
  : S extends 'sheet'
    ? SectionValues['sheet'] | NpcStatBlockSheet
    : SectionValues[S];

/** Seals and stores the next revision; revision 1 brings the DM grant along */
export async function saveNpcSection<S extends CharacterSectionName>(
  campaignId: string,
  npcId: string,
  section: S,
  value: NpcSectionValue<S>,
  handle: SectionHandle,
  keys: CampaignKeys,
  identity: Identity,
  /** The save outlives the page; true while it closes */
  leaving?: boolean,
): Promise<SectionHandle> {
  const revision = handle.revision + 1;
  const envelope = await sealSection(handle.key, { characterId: npcId, section, keyVersion: handle.keyVersion, revision }, value, identity.signingKeys);
  if (revision === 1) {
    const dm = dmTarget(keys);
    const dmWrappedKey = await wrapKeyForDm(handle.key, wrapContext(npcId, section, handle.keyVersion, 'campaign_gm', campaignId), dm.publicKeys);
    await post(campaignId, npcId, { action: 'section', section, envelope, dmWrappedKey, dmKeyVersion: dm.version });
  } else {
    await post(campaignId, npcId, { action: 'section', section, envelope, ...(leaving ? { leaving: true as const } : {}) }, leaving !== undefined);
  }
  recordRevision(npcId, section, revision);
  return { ...handle, revision };
}

export const npcCard = (name: string, role: string, portrait: CharacterCardSection['portrait'] = null): CharacterCardSection => ({
  version: SECTION_VERSION,
  name,
  portrait,
  classLabel: role,
  speciesLabel: '',
  level: 1,
});

/** The empty row of a new NPC, a draft until `completeNpc` */
export const createNpcRow = (campaignId: string) => request(npcsUrl(campaignId), { method: 'POST', body: '{}' }, createdWire);

export const completeNpc = (campaignId: string, npcId: string) => post(campaignId, npcId, { action: 'status', status: 'complete' });

/**
 * A DM role creates an NPC: the row, then card and story sealed with new
 * section keys for the DM key; revealed NPCs also get the card grant of the
 * campaign key. Returns the public id.
 */
export async function createNpc(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  card: CharacterCardSection,
  story: CharacterStorySection,
  revealed: boolean,
): Promise<{ id: string; publicId: string }> {
  const created = await createNpcRow(campaignId);
  const cardHandle = newSectionHandle(created.keyVersion);
  await saveNpcSection(campaignId, created.id, 'card', card, cardHandle, keys, identity);
  await saveNpcSection(campaignId, created.id, 'story', story, newSectionHandle(created.keyVersion), keys, identity);
  await completeNpc(campaignId, created.id);
  if (revealed) await revealWithKey(campaignId, created.id, created.keyVersion, cardHandle.key, keys);
  return { id: created.id, publicId: created.publicId };
}

async function revealWithKey(campaignId: string, npcId: string, keyVersion: number, cardKey: Uint8Array, keys: CampaignKeys): Promise<void> {
  const campaignKey = keys.keys.campaign;
  if (!campaignKey) throw new CharacterApiError(422, 'campaign keys missing');
  const wrappedKey = await wrapKeyWithCampaignKey(cardKey, wrapContext(npcId, 'card', keyVersion, 'campaign', campaignId), campaignKey.key);
  await post(campaignId, npcId, { action: 'grants', grants: [{ section: 'card', recipientKind: 'campaign', campaignKeyVersion: campaignKey.version, wrappedKey }] });
  await post(campaignId, npcId, { action: 'reveal', revealed: true });
}

/**
 * Reveals the card to all members or hides it again. Hiding seals the card
 * with a new key, so members who kept the old one can't read later changes.
 */
export async function setNpcRevealed(record: NpcRecord, revealed: boolean, list: NpcListResponse, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (!revealed) {
    // Before the first write, so nothing stays half done
    assignedKeys(record, list);
    await post(record.campaignId, record.id, { action: 'reveal', revealed: false });
    await rekeyCard(record, list, keys, identity);
    return;
  }
  const key = await sectionKey(record, 'card', keys, identity);
  if (!key) throw new CharacterApiError(422, 'locked');
  await revealWithKey(record.campaignId, record.id, record.keyVersion, key, keys);
}

/** Seals the card's next revision with a new key at the same key version; its grants are replaced in the same step */
async function rekeyCard(record: NpcRecord, list: NpcListResponse, keys: CampaignKeys, identity: Identity): Promise<void> {
  const opened = await openNpcSection(record, 'card', list, keys, identity);
  if (!opened.ok) throw new CharacterApiError(422, 'locked');
  const dm = dmTarget(keys);
  const assigned = assignedKeys(record, list);
  const { key } = newSectionHandle(record.keyVersion);
  const revision = opened.handle.revision + 1;
  const envelope = await sealSection(key, { characterId: record.id, section: 'card', keyVersion: record.keyVersion, revision }, opened.value, identity.signingKeys);
  const grants: NpcGrantWrite[] = [
    {
      section: 'card',
      recipientKind: 'campaign_gm',
      campaignKeyVersion: dm.version,
      wrappedKey: await wrapKeyForDm(key, wrapContext(record.id, 'card', record.keyVersion, 'campaign_gm', record.campaignId), dm.publicKeys),
    },
  ];
  if (assigned) {
    grants.push({
      section: 'card',
      recipientKind: 'controller',
      wrappedKey: await wrapKeyForController(key, wrapContext(record.id, 'card', record.keyVersion, 'controller', assigned.controllerId), assigned.publicKeys),
    });
  }
  await post(record.campaignId, record.id, { action: 'reseal', section: 'card', envelope, grants });
  recordRevision(record.id, 'card', revision);
}

/** The NPC still holds notes for DM roles only that could not be moved, so nobody was given its sheet */
export class NpcNotesKept extends Error {
  override name = 'NpcNotesKept';
}

/**
 * Assigns the NPC to a member (or nobody). The member gets card and story,
 * and with play permission also sheet and play state. The server keeps only
 * the story back until a DM role has looked at it, so the notes in sheet and
 * play state are moved before anybody gets those two.
 */
export async function assignNpc(record: NpcRecord, userId: string | null, canPlay: boolean, list: NpcListResponse, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (userId && !list.memberKeys[userId]) throw new CharacterApiError(422, 'member keys missing');
  // Every list of NPCs reads this file and few assign one, so the ledger loads here; before the first write, so nothing stays half done
  const [{ shareNpcEntries }, { settleNpc }] = await Promise.all([import('../campaign/inventoryStore'), import('./secretStore')]);
  if (userId && canPlay) {
    await settleNpc(record.campaignId, record.id, keys, identity).catch((err: unknown) => {
      console.error('[npc] Checking a story failed:', err instanceof Error ? err.name : 'unknown');
      throw new NpcNotesKept();
    });
  }
  await post(record.campaignId, record.id, { action: 'controller', userId, canPlay });
  // The ledger entries follow the reader: the member, or the owner again
  const reader = userId ?? record.ownerId;
  const readerKeys = list.memberKeys[reader];
  if (readerKeys) await shareNpcEntries(record.campaignId, record.id, keys, { userId: reader, publicKeys: readerKeys });
  if (!userId) return;
  const publicKeys = list.memberKeys[userId];
  if (!publicKeys) throw new CharacterApiError(422, 'member keys missing');
  const sections: CharacterSectionName[] = canPlay ? ['card', 'story', 'sheet', 'state'] : ['card', 'story'];
  const grants: NpcGrantWrite[] = [];
  for (const section of sections) {
    const key = await sectionKey(record, section, keys, identity);
    if (!key) continue;
    grants.push({ section, recipientKind: 'controller', wrappedKey: await wrapKeyForController(key, wrapContext(record.id, section, record.keyVersion, 'controller', userId), publicKeys) });
  }
  if (grants.length) await post(record.campaignId, record.id, { action: 'grants', grants });
}

/** How the NPC fights: no sheet, class levels (the player character sheet) or a stat block */
export async function setNpcCombat(record: NpcRecord, combat: NpcCombat): Promise<void> {
  await post(record.campaignId, record.id, { action: 'combat', combat });
}

/**
 * Stores the combat sheet of either kind together with a play state of the
 * same kind. A new section gets the DM grant (revision 1) and, with play
 * permission, the controller grant; a section that changes its kind keeps
 * its key and grants and continues its revisions. The play state starts
 * empty whenever it is missing or of the other kind.
 */
async function saveCombat<Sheet extends NpcSectionValue<'sheet'>, State extends NpcSectionValue<'state'>>(
  record: NpcRecord,
  combat: 'build' | 'statblock',
  sheet: { value: Sheet; handle: SectionHandle | null },
  state: { empty: () => State; parse: (value: unknown) => unknown; reset?: boolean },
  list: NpcListResponse,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  const { campaignId, id, keyVersion } = record;
  // New sections are given to the assigned member, too: asked before the first write (only DM roles add sections)
  const assigned = record.settings.canPlay && (!record.sections.sheet || !record.sections.state) ? assignedKeys(record, list) : null;
  const created: { section: CharacterSectionName; key: Uint8Array }[] = [];
  const sheetHandle = sheet.handle ?? (await nextHandle(record, 'sheet', keys, identity));
  await saveNpcSection(campaignId, id, 'sheet', sheet.value, sheetHandle, keys, identity);
  if (!record.sections.sheet) created.push({ section: 'sheet', key: sheetHandle.key });

  const current = record.sections.state && !state.reset ? await openNpcSectionWith(record, 'state', state.parse, list, keys, identity) : null;
  if (!current?.ok) {
    const stateHandle = await nextHandle(record, 'state', keys, identity);
    await saveNpcSection(campaignId, id, 'state', state.empty(), stateHandle, keys, identity);
    if (!record.sections.state) created.push({ section: 'state', key: stateHandle.key });
  }
  if (record.settings.combat !== combat) await setNpcCombat(record, combat);

  if (created.length > 0 && assigned) {
    const grants: NpcGrantWrite[] = await Promise.all(
      created.map(async ({ section, key }) => ({
        section,
        recipientKind: 'controller' as const,
        wrappedKey: await wrapKeyForController(key, wrapContext(id, section, keyVersion, 'controller', assigned.controllerId), assigned.publicKeys),
      })),
    );
    await post(campaignId, id, { action: 'grants', grants });
  }
}

/**
 * A DM role stores the NPC's sheet with class levels. The first sheet also
 * gets an empty play state, because only DM roles may add sections with
 * their grants; the assigned member with play permission gets both keys.
 * The card follows the sheet's level.
 */
export async function saveNpcSheet(
  record: NpcRecord,
  sheet: CharacterSheetSection,
  current: { handle: SectionHandle } | null,
  card: { value: CharacterCardSection; handle: SectionHandle } | null,
  list: NpcListResponse,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  await saveCombat(record, 'build', { value: sheet, handle: current?.handle ?? null }, { empty: emptyPlayState, parse: parsePlayState }, list, keys, identity);
  if (card && card.value.level !== sheet.build.level) {
    await saveNpcSection(record.campaignId, record.id, 'card', { ...card.value, level: sheet.build.level }, card.handle, keys, identity);
  }
}

/**
 * A DM role stores the NPC's stat block; see `saveNpcSheet`. `freshState`
 * starts the play state anew (another stat block was chosen as the base).
 */
export async function saveNpcStatBlock(
  record: NpcRecord,
  sheet: NpcStatBlockSheet,
  current: { handle: SectionHandle } | null,
  freshState: boolean,
  list: NpcListResponse,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  const state = { empty: emptyStatBlockPlay, parse: parseNpcStatBlockPlay, reset: freshState };
  await saveCombat(record, 'statblock', { value: sheet, handle: current?.handle ?? null }, state, list, keys, identity);
}

/** The story at `revision` (0: there is none) holds nothing the assigned member must not read */
export async function confirmNpcStory(campaignId: string, npcId: string, revision: number): Promise<void> {
  await post(campaignId, npcId, { action: 'storyChecked', revision });
}

export async function deleteNpc(record: NpcRecord): Promise<void> {
  await request(`${npcsUrl(record.campaignId)}/${record.id}`, { method: 'DELETE' });
}
