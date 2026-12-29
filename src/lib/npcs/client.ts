/**
 * Browser side of NPC characters (plan 20261211_plan_phaseP2e_npcs).
 *
 * Section keys of an NPC are reached through the DM key, the campaign key
 * (card, while revealed) or the controller grant. Signatures are checked
 * against the user who sealed the revision, and that user must be a DM role
 * or the controller with play permission. Every revision 1 brings its key
 * wrapped for the DM key, so every DM role can open and continue it.
 */
import { openSection, sealSection, type CharacterSectionName } from '../crypto/characterSections';
import {
  unwrapKeyForController,
  unwrapKeyForDm,
  unwrapKeyWithCampaignKey,
  wrapKeyForController,
  wrapKeyForDm,
  wrapKeyWithCampaignKey,
  type KeyWrapContext,
} from '../crypto/keyWrap';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { CharacterApiError, createdWire, newSectionHandle, parseSectionValue, recordRevision, request, type OpenResult, type SectionHandle, type SectionValues } from '../characters/client';
import { SECTION_VERSION, type CharacterCardSection, type CharacterSheetSection, type CharacterStorySection } from '../rules/srd521/parse';
import { emptyPlayState, parsePlayState } from '../play/state';
import { emptyStatBlockPlay, npcStatBlockSheet, parseNpcStatBlockPlay, type NpcStatBlockPlay, type NpcStatBlockSheet } from './statBlock';
import type { LocalizedText } from '../srd/content';
import type { MonsterData } from '../srd/schema';
import type { CharacterBuild } from '../rules/srd521/types';
import { npcListWire, type NpcAction, type NpcCombat, type NpcGrantWrite, type NpcListResponse, type NpcRecord } from './wire';

const base = (campaignId: string) => `/api/campaigns/${campaignId}/npcs`;

/** `uncheckedOnly`: those whose story no DM role has looked at since the character became an NPC (secretStore.ts) */
export async function fetchNpcs(campaignId: string, { uncheckedOnly = false }: { uncheckedOnly?: boolean } = {}): Promise<NpcListResponse> {
  return request(`${base(campaignId)}${uncheckedOnly ? '?story=unchecked' : ''}`, { method: 'GET' }, npcListWire);
}

const post = (campaignId: string, npcId: string, action: NpcAction) =>
  request(`${base(campaignId)}/${npcId}`, { method: 'POST', body: JSON.stringify(action) });

const wrapContext = (npcId: string, section: CharacterSectionName, keyVersion: number, recipientKind: KeyWrapContext['recipientKind'], recipientId: string): KeyWrapContext => ({
  characterId: npcId,
  section,
  keyVersion,
  recipientKind,
  recipientId,
});

/** The section key through a grant the caller can open, or null */
async function sectionKey(record: NpcRecord, section: CharacterSectionName, keys: CampaignKeys, identity: Identity): Promise<Uint8Array | null> {
  const stored = record.sections[section];
  if (!stored) return null;
  const version = stored.envelope.keyVersion;
  for (const grant of stored.grants) {
    try {
      if (grant.recipientKind === 'campaign_gm' && keys.dmKeypair && grant.campaignKeyVersion === keys.state.versions.dm) {
        return await unwrapKeyForDm(grant.wrappedKey, wrapContext(record.id, section, version, 'campaign_gm', record.campaignId), keys.dmKeypair.privateKeys);
      }
      if (grant.recipientKind === 'controller' && record.settings.controllerId === identity.userId) {
        return await unwrapKeyForController(grant.wrappedKey, wrapContext(record.id, section, version, 'controller', identity.userId), identity.privateKeys);
      }
      const campaignKey = keys.keys.campaign;
      if (grant.recipientKind === 'campaign' && campaignKey && grant.campaignKeyVersion === campaignKey.version) {
        return await unwrapKeyWithCampaignKey(grant.wrappedKey, wrapContext(record.id, section, version, 'campaign', record.campaignId), campaignKey.key);
      }
    } catch {
      // Try the next grant
    }
  }
  return null;
}

/** Signers accepted for an NPC: DM roles, and the controller with play permission */
export function signerAllowed(record: NpcRecord, signer: string | null, list: NpcListResponse): boolean {
  if (!signer) return false;
  if (list.dmIds.includes(signer)) return true;
  return record.settings.canPlay && record.settings.controllerId === signer;
}

export type NpcOpenResult<T> =
  | { ok: true; value: T; handle: SectionHandle; rollback: boolean; raw: unknown; plaintext: Uint8Array }
  | { ok: false; reason: 'missing' | 'damaged' | 'locked' };

/** Opens a section and reads its value with `parse` (the stat block sections have their own shapes) */
export async function openNpcSectionWith<T>(
  record: NpcRecord,
  section: CharacterSectionName,
  parse: (value: unknown) => T | null,
  list: NpcListResponse,
  keys: CampaignKeys,
  identity: Identity,
): Promise<NpcOpenResult<T>> {
  const stored = record.sections[section];
  if (!stored) return { ok: false, reason: 'missing' };
  const signerKeys = stored.signedBy ? list.signers[stored.signedBy] : null;
  if (!signerKeys || !signerAllowed(record, stored.signedBy, list)) return { ok: false, reason: 'damaged' };
  const key = await sectionKey(record, section, keys, identity);
  if (!key) return { ok: false, reason: 'locked' };
  const { envelope } = stored;
  try {
    const opened = await openSection(key, { characterId: record.id, section, keyVersion: envelope.keyVersion, revision: envelope.revision }, envelope, signerKeys);
    const value = parse(opened.value);
    if (value === null) return { ok: false, reason: 'damaged' };
    const rollback = recordRevision(record.id, section, envelope.revision) === 'rollback';
    return { ok: true, value, handle: { key, keyVersion: envelope.keyVersion, revision: envelope.revision }, rollback, raw: opened.value, plaintext: opened.plaintext };
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}

export async function openNpcSection<S extends CharacterSectionName>(
  record: NpcRecord,
  section: S,
  list: NpcListResponse,
  keys: CampaignKeys,
  identity: Identity,
): Promise<OpenResult<S, 'missing' | 'damaged' | 'locked'>> {
  return openNpcSectionWith(record, section, (value) => parseSectionValue(section, value), list, keys, identity) as Promise<OpenResult<S, 'missing' | 'damaged' | 'locked'>>;
}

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

/** Seals and stores the next revision; revision 1 brings the DM grant along */
/** What an NPC section holds: a character's section, or for NPCs with a stat block its sheet and play state */
export type NpcSectionValue<S extends CharacterSectionName> = S extends 'state'
  ? SectionValues['state'] | NpcStatBlockPlay
  : S extends 'sheet'
    ? SectionValues['sheet'] | NpcStatBlockSheet
    : SectionValues[S];

export async function saveNpcSection<S extends CharacterSectionName>(
  campaignId: string,
  npcId: string,
  section: S,
  value: NpcSectionValue<S>,
  handle: SectionHandle,
  keys: CampaignKeys,
  identity: Identity,
): Promise<SectionHandle> {
  const revision = handle.revision + 1;
  const envelope = await sealSection(handle.key, { characterId: npcId, section, keyVersion: handle.keyVersion, revision }, value, identity.signingKeys);
  if (revision === 1) {
    const dm = dmTarget(keys);
    const dmWrappedKey = await wrapKeyForDm(handle.key, wrapContext(npcId, section, handle.keyVersion, 'campaign_gm', campaignId), dm.publicKeys);
    await post(campaignId, npcId, { action: 'section', section, envelope, dmWrappedKey, dmKeyVersion: dm.version });
  } else {
    await post(campaignId, npcId, { action: 'section', section, envelope });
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
  const created = await request(base(campaignId), { method: 'POST', body: '{}' }, createdWire);
  const cardHandle = newSectionHandle(created.keyVersion);
  await saveNpcSection(campaignId, created.id, 'card', card, cardHandle, keys, identity);
  await saveNpcSection(campaignId, created.id, 'story', story, newSectionHandle(created.keyVersion), keys, identity);
  await post(campaignId, created.id, { action: 'status', status: 'complete' });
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
  const controllerId = record.settings.controllerId;
  const controllerKeys = controllerId ? list.memberKeys[controllerId] : null;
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
  if (controllerId && controllerKeys) {
    grants.push({
      section: 'card',
      recipientKind: 'controller',
      wrappedKey: await wrapKeyForController(key, wrapContext(record.id, 'card', record.keyVersion, 'controller', controllerId), controllerKeys),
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
  const readerKeys = list.memberKeys[userId ?? record.ownerId];
  if (readerKeys) await shareNpcEntries(record.campaignId, record.id, keys, readerKeys);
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

  const controllerId = record.settings.controllerId;
  const controllerKeys = controllerId ? list.memberKeys[controllerId] : null;
  if (created.length > 0 && controllerId && controllerKeys && record.settings.canPlay) {
    const grants: NpcGrantWrite[] = await Promise.all(
      created.map(async ({ section, key }) => ({
        section,
        recipientKind: 'controller' as const,
        wrappedKey: await wrapKeyForController(key, wrapContext(id, section, keyVersion, 'controller', controllerId), controllerKeys),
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

/** Combat values a new NPC copies from a commoner */
export type NpcCombatCopy = { kind: 'statblock'; name: LocalizedText; data: MonsterData } | { kind: 'build'; build: CharacterBuild };

/**
 * Copies a commoner's stat block or class levels to a new NPC (an
 * independent copy). Runs after `createNpc`, with the fresh record.
 */
export async function copyNpcCombat(campaignId: string, npcId: string, combat: NpcCombatCopy, keys: CampaignKeys, identity: Identity): Promise<void> {
  const list = await fetchNpcs(campaignId);
  const record = list.records.find((entry) => entry.id === npcId);
  if (!record) throw new CharacterApiError(404, 'npc missing');
  if (combat.kind === 'statblock') {
    await saveNpcStatBlock(record, npcStatBlockSheet(combat.name, combat.data, 'commoner'), null, false, list, keys, identity);
  } else {
    await saveNpcSheet(record, { version: SECTION_VERSION, build: combat.build, notes: '' }, null, null, list, keys, identity);
  }
}

/** The story at `revision` (0: there is none) holds nothing the assigned member must not read */
export async function confirmNpcStory(campaignId: string, npcId: string, revision: number): Promise<void> {
  await post(campaignId, npcId, { action: 'storyChecked', revision });
}

export async function deleteNpc(record: NpcRecord): Promise<void> {
  await request(`${base(record.campaignId)}/${record.id}`, { method: 'DELETE' });
}

/** Names of the NPCs whose card the caller can open (campaign log, lists) */
export async function npcNames(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, string>> {
  const list = await fetchNpcs(campaignId);
  const names = new Map<string, string>();
  await Promise.all(
    list.records.map(async (record) => {
      const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
      if (card?.ok) names.set(record.id, card.value.name);
    }),
  );
  return names;
}
