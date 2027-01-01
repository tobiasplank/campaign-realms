/**
 * Browser side of NPC characters (plan 20261211_plan_phaseP2e_npcs).
 *
 * Section keys of an NPC are reached through the DM key, the campaign key
 * (card, while revealed) or the controller grant. Signatures are checked
 * against the user who sealed the revision (`signed_by`). It says that they
 * were allowed to write when they stored it: the database checks the role
 * then, enters the signer itself and takes only the next revision. Only the
 * server vouches for that, so their role today decides nothing here, and an
 * NPC stays readable after its DM left. Once an account is deleted and its
 * keys are gone, what is known about the row counts instead (`origin`). Storing them stands in saving.ts.
 */
import { openSection, type CharacterSectionName } from '../crypto/characterSections';
import { markPart, sectionRow, signerOf, type FormerMark } from '../crypto/formerMembers';
import { unwrapKeyForController, unwrapKeyForDm, unwrapKeyWithCampaignKey, type KeyWrapContext } from '../crypto/keyWrap';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { parseSectionValue, recordRevision, request, type OpenResult, type SectionHandle } from '../characters/client';
import type { CardSummary } from '../campaign/characterCards';
import { npcListWire, type NpcListResponse, type NpcRecord } from './wire';

export const npcsUrl = (campaignId: string) => `/api/campaigns/${campaignId}/npcs`;

/** `uncheckedOnly`: those whose story no DM role has looked at since the character became an NPC (secretStore.ts) */
export async function fetchNpcs(campaignId: string, { uncheckedOnly = false }: { uncheckedOnly?: boolean } = {}): Promise<NpcListResponse> {
  return request(`${npcsUrl(campaignId)}${uncheckedOnly ? '?story=unchecked' : ''}`, { method: 'GET' }, npcListWire);
}

export const wrapContext = (npcId: string, section: CharacterSectionName, keyVersion: number, recipientKind: KeyWrapContext['recipientKind'], recipientId: string): KeyWrapContext => ({
  characterId: npcId,
  section,
  keyVersion,
  recipientKind,
  recipientId,
});

/** The section key through a grant the caller can open, or null */
export async function sectionKey(record: NpcRecord, section: CharacterSectionName, keys: CampaignKeys, identity: Identity): Promise<Uint8Array | null> {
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

export type NpcOpenResult<T> =
  | { ok: true; value: T; handle: SectionHandle; rollback: boolean; raw: unknown; plaintext: Uint8Array; former?: FormerMark }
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
  const { envelope, origin } = stored;
  const signer = signerOf(envelope.sig, stored.signedBy ? list.signers[stored.signedBy] : null, origin, sectionRow(record.id, section, envelope));
  if (!signer) return { ok: false, reason: 'damaged' };
  const key = await sectionKey(record, section, keys, identity);
  if (!key) return { ok: false, reason: 'locked' };
  try {
    const opened = await openSection(key, { characterId: record.id, section, keyVersion: envelope.keyVersion, revision: envelope.revision }, envelope, signer);
    const value = parse(opened.value);
    if (value === null) return { ok: false, reason: 'damaged' };
    const rollback = recordRevision(record.id, section, envelope.revision) === 'rollback';
    return { ok: true, value, handle: { key, keyVersion: envelope.keyVersion, revision: envelope.revision }, rollback, raw: opened.value, plaintext: opened.plaintext, ...markPart(envelope.sig, origin) };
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

/** Name and picture of the NPCs whose card the caller can open */
export async function npcFaces(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, Pick<CardSummary, 'name' | 'portrait' | 'art'>>> {
  const list = await fetchNpcs(campaignId);
  const faces = new Map<string, Pick<CardSummary, 'name' | 'portrait' | 'art'>>();
  await Promise.all(
    list.records.map(async (record) => {
      const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
      if (card?.ok) faces.set(record.id, { name: card.value.name, portrait: card.value.portrait ?? null, art: card.value.art });
    }),
  );
  return faces;
}

/**
 * Names every member can read: of revealed NPCs, opened with nothing but the
 * campaign key, as a member's browser does. One that is only assigned to a
 * member is known to that member alone.
 */
export async function npcNamesForAll(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, string>> {
  const list = await fetchNpcs(campaignId);
  const names = new Map<string, string>();
  for (const record of list.records) {
    const { card } = record.sections;
    if (!record.settings.revealed || !card) continue;
    const shared = { ...record, sections: { card: { ...card, grants: card.grants.filter(({ recipientKind }) => recipientKind === 'campaign') } } };
    const opened = await openNpcSection(shared, 'card', list, keys, identity).catch(() => null);
    if (opened?.ok) names.set(record.id, opened.value.name);
  }
  return names;
}

/** Names of the NPCs whose card the caller can open (campaign log, lists) */
export async function npcNames(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, string>> {
  return new Map([...(await npcFaces(campaignId, keys, identity))].map(([id, face]) => [id, face.name]));
}
