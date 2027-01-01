/**
 * Browser side of encrypted characters (plan sections 6.3 to 6.10):
 * section keys, sealing and opening sections, the API calls and portraits.
 *
 * Every section has its own random AES-256 key, wrapped for the owner in
 * `character_key_grants`. Opening a section verifies the owner's signature
 * before decrypting, then the strict parsers from the rules engine run; a
 * section that fails any step is reported as damaged, never shown in part.
 */
import { pictureBlob } from '../images/pictureBlob';
import { markPart, sectionRow, signerOf, type FormerMark } from '../crypto/formerMembers';
import { apiFetch } from '../api/request';
import { generateRawAesKey } from '../crypto/aes';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import { openSection, sealSection, type CharacterSectionName, type SectionEnvelope } from '../crypto/characterSections';
import type { SigningPublicKeys } from '../crypto/types';
import { checkRevision, localStorageRevisionStore } from '../crypto/revisionGuard';
import {
  decryptPortrait,
  encryptPortrait,
  unwrapKeyForOwner,
  wrapKeyForDm,
  wrapKeyForOwner,
  wrapKeyWithCampaignKey,
  type KeyWrapContext,
} from '../crypto/keyWrap';
import { CHARACTER_SECTIONS } from '../crypto/characterSections';
import type { CampaignKeys } from '../campaign/keys';
import { LIMITS, parseCharacterCard, parseCharacterSheet, parseCharacterStory } from '../rules/srd521/parse';
import type { CharacterCardSection, CharacterSheetSection, CharacterStorySection } from '../rules/srd521/parse';
import type { Identity } from '../crypto/identity';
import { MAX_PORTRAIT_EDGE, PORTRAIT_BUCKET, portraitSource, type PortraitFile } from './portrait';
import { parsePlayState, type CharacterPlayState } from '../play/state';
import { reducePlayState } from '../play/detach';
import { buildRefs, isFormerRef, reduceReferences } from '../rules/srd521/references';
import type { OwnerCheckpointReason } from './checkpoints';
import { approvalRecordWire, campaignCharacterRecordWire, characterHeadWire, characterRecordWire, toCharacterStatus, trueWire, type ApprovalRecord, type CampaignCharacterRecord, type CampaignRecipientKind, type CharacterHead, type CharacterRecord, type CharacterStatus, type StoredSection } from './wire';
import type { CharacterOutline } from './freshRecords';
import { fetchWire, type ErrorFactory } from '../api/client';
import { wasRefused } from '../api/refused';
import { arr, bool, int, looseObject, narrowed, nullable, obj, raw, record, str, type Parser } from '../api/wire';
import { toCampaignRole } from '../campaign/roles';
import type { CampaignCharacterLists, CampaignPlayer } from './server';

export interface SectionValues {
  card: CharacterCardSection;
  sheet: CharacterSheetSection;
  story: CharacterStorySection;
  state: CharacterPlayState;
}

const PARSERS: { [S in CharacterSectionName]: (value: unknown) => SectionValues[S] | null } = {
  card: parseCharacterCard,
  sheet: parseCharacterSheet,
  story: parseCharacterStory,
  state: parsePlayState,
};

/** Key and revision of a section the browser holds open */
export interface SectionHandle {
  key: Uint8Array;
  keyVersion: number;
  /** Last stored revision, 0 when the section doesn't exist yet */
  revision: number;
}

export type OpenResult<S extends CharacterSectionName, Failure extends string = 'missing' | 'damaged'> =
  | {
      ok: true;
      value: SectionValues[S];
      /** Who sealed it deleted their account */
      former?: FormerMark;
      handle: SectionHandle;
      rollback: boolean;
      /** Decrypted JSON as stored, for re-encrypting without changing a byte */
      raw: unknown;
      /** Unpadded plaintext, for approval hashes */
      plaintext: Uint8Array;
    }
  | { ok: false; reason: Failure };

/** Error with the server's translated message (413 quota, 429 rate limit, 409 conflict) */
export class CharacterApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const revisionStore = localStorageRevisionStore();

const SECTION_PAUSE_MS = 1100;
const SECTION_TRIES = 3;

/** Remembers the highest verified revision of a section (rollback warning) */
export const recordRevision = (characterId: string, section: CharacterSectionName, revision: number) =>
  checkRevision(revisionStore, characterId, section, revision);

/** Strict parser of a decrypted section value */
export const parseSectionValue = <S extends CharacterSectionName>(section: S, value: unknown): SectionValues[S] | null => PARSERS[section](value);

export function ownerContext(characterId: string, section: CharacterSectionName, keyVersion: number, identity: Pick<Identity, 'userId'>): KeyWrapContext {
  return { characterId, section, keyVersion, recipientKind: 'owner', recipientId: identity.userId };
}

export function newSectionHandle(keyVersion: number): SectionHandle {
  return { key: generateRawAesKey(), keyVersion, revision: 0 };
}

export async function openOwnSection<S extends CharacterSectionName>(
  characterId: string,
  section: S,
  stored: StoredSection | undefined,
  identity: Identity,
  /** False for older revisions (checkpoints): they must not trip the rollback warning */
  guard = true,
  /** Who signed the sections: the owner, or the former owner of a handed-over character until it is re-encrypted (null when that account is gone) */
  signer: SigningPublicKeys | null = identity.publicKeys,
): Promise<OpenResult<S>> {
  if (!stored) return { ok: false, reason: 'missing' };
  if (!stored.wrappedKey) return { ok: false, reason: 'damaged' };
  const { envelope, origin } = stored;
  const signedBy = signerOf(envelope.sig, signer, origin, sectionRow(characterId, section, envelope));
  if (!signedBy) return { ok: false, reason: 'damaged' };
  try {
    const key = await unwrapKeyForOwner(stored.wrappedKey, ownerContext(characterId, section, envelope.keyVersion, identity), identity.privateKeys);
    const opened = await openSection(
      key,
      { characterId, section, keyVersion: envelope.keyVersion, revision: envelope.revision },
      envelope,
      signedBy,
    );
    const value = PARSERS[section](opened.value);
    if (!value) return { ok: false, reason: 'damaged' };
    // Recorded only after the signature was verified (revisionGuard.ts)
    const rollback = guard && checkRevision(revisionStore, characterId, section, envelope.revision) === 'rollback';
    return {
      ok: true,
      value,
      handle: { key, keyVersion: envelope.keyVersion, revision: envelope.revision },
      rollback,
      raw: opened.value,
      plaintext: opened.plaintext,
      ...markPart(envelope.sig, origin),
    };
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}

// Without a server text the views show their own fallback, which they do for status 500
const characterError: ErrorFactory = (status, message) => (message ? new CharacterApiError(status, message) : new CharacterApiError(500, 'unexpected-response'));

/** JSON request of the character routes; the answer is read only through `parser` (audit WP-21) */
export function request(url: string, init: RequestInit): Promise<unknown>;
export function request<T>(url: string, init: RequestInit, parser: Parser<T>): Promise<T>;
export function request(url: string, init: RequestInit, parser: Parser<unknown> = raw): Promise<unknown> {
  return fetchWire(url, init, parser, characterError);
}

/** The caller's own character as stored now (after autosaves), or null */
export async function fetchOwnCharacter(characterId: string): Promise<CharacterRecord | null> {
  const records = await fetchOwnCharacters();
  return records.find((record) => record.id === characterId) ?? null;
}

/** Keys, campaign and revisions of an own character; null when it is not the caller's (any more) */
export async function fetchCharacterHead(characterId: string): Promise<CharacterHead | null> {
  try {
    return (await request(`/api/characters/${characterId}`, { method: 'GET' }, looseObject({ character: characterHeadWire }))).character;
  } catch (err) {
    if (err instanceof CharacterApiError && err.status === 404) return null;
    throw err;
  }
}

export const createdWire = looseObject({ id: str, publicId: str, keyVersion: int });

/** Creates an empty draft; `reserveCampaignId`: a DM role parks it in reserve for a later player of that campaign */
export async function createCharacter(reserveCampaignId?: string): Promise<{ id: string; publicId: string; keyVersion: number }> {
  return request('/api/characters', { method: 'POST', body: JSON.stringify(reserveCampaignId ? { reserveCampaignId } : {}) }, createdWire);
}

/**
 * Seals the next revision of a section and stores it. Returns the handle
 * with the new revision; the first save also stores the owner grant.
 */
export async function saveSection<S extends CharacterSectionName>(
  characterId: string,
  section: S,
  value: SectionValues[S],
  handle: SectionHandle,
  identity: Identity,
): Promise<SectionHandle> {
  return (await storeSection(characterId, section, value, handle, identity)).handle;
}

/** The database takes a section once a second: one that comes too soon waits and is sent again */
async function afterPause<T>(send: () => Promise<T>): Promise<T> {
  for (let left = SECTION_TRIES; ; left--) {
    try {
      return await send();
    } catch (err) {
      if (left <= 1 || !(err instanceof CharacterApiError) || err.status !== 429) throw err;
      await new Promise((resolve) => setTimeout(resolve, SECTION_PAUSE_MS));
    }
  }
}

/**
 * Like `saveSection`, but also returns the campaign log entry the save
 * wrote (null outside a campaign), so the owner can add details to it
 * (src/components/character/logReport.ts). `draft`: the page holds a draft;
 * the server refuses when it was finished elsewhere in the meantime.
 */
export async function saveSectionWithLog<S extends CharacterSectionName>(
  characterId: string,
  section: S,
  value: SectionValues[S],
  handle: SectionHandle,
  identity: Identity,
  draft = false,
): Promise<{ handle: SectionHandle; logId: string | null }> {
  const { handle: next, logId } = await storeSection(characterId, section, value, handle, identity, null, draft);
  return { handle: next, logId };
}

/**
 * Like `saveSection`, but also returns the stored section as the server now
 * holds it, so a page can keep its record current (rekey and reshare need
 * the latest envelope of every section).
 */
export async function storeSection<S extends CharacterSectionName>(
  characterId: string,
  section: S,
  value: SectionValues[S],
  handle: SectionHandle,
  identity: Identity,
  ownerWrappedKey: string | null = null,
  draft = false,
): Promise<{ handle: SectionHandle; stored: StoredSection; logId: string | null }> {
  // Never store what this browser could not read back (the parsers bound every list)
  if (!PARSERS[section](JSON.parse(JSON.stringify(value)))) throw new CharacterApiError(400, 'invalid-section');
  const revision = handle.revision + 1;
  const envelope: SectionEnvelope = await sealSection(
    handle.key,
    { characterId, section, keyVersion: handle.keyVersion, revision },
    value,
    identity.signingKeys,
  );
  const wrappedKey =
    revision === 1
      ? await wrapKeyForOwner(handle.key, ownerContext(characterId, section, handle.keyVersion, identity), identity.publicKeys)
      : undefined;
  const sent = JSON.stringify({ envelope, ...(draft ? { draft } : {}), ...(wrappedKey ? { wrappedKey } : {}) });
  const body = await afterPause(() =>
    request(`/api/characters/${characterId}/sections/${section}`, { method: 'PUT', body: sent }, looseObject({}, { logId: nullable(str) })),
  );
  checkRevision(revisionStore, characterId, section, revision);
  const logId = body.logId ?? null;
  return { handle: { ...handle, revision }, stored: { envelope, wrappedKey: wrappedKey ?? ownerWrappedKey }, logId };
}

/** Parks an own character in reserve for a campaign (`null`: out of reserve; the character limit applies again) */
export async function setCharacterReserve(characterId: string, campaignId: string | null): Promise<void> {
  await request(`/api/characters/${characterId}/reserve`, { method: 'POST', body: JSON.stringify({ campaignId }) });
}

export async function setCharacterStatus(characterId: string, status: CharacterStatus): Promise<void> {
  await request(`/api/characters/${characterId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

export async function deleteCharacter(characterId: string, media: string[]): Promise<void> {
  await request(`/api/characters/${characterId}`, { method: 'DELETE', body: JSON.stringify({ media }) });
}

/** Answer of a step after which the server keeps a checkpoint; `kept` is null or missing when it couldn't tell */
export const keptWire = looseObject({}, { kept: nullable(bool) });

/** Copies the live card, sheet and story as a checkpoint; null when nothing changed since the newest one */
export async function createCheckpoint(characterId: string, reason: OwnerCheckpointReason): Promise<string | null> {
  const body = await request(`/api/characters/${characterId}/checkpoints`, { method: 'POST', body: JSON.stringify({ reason }) }, looseObject({ id: nullable(str) }));
  return body.id;
}

export async function deleteCheckpoint(characterId: string, checkpointId: string): Promise<void> {
  await request(`/api/characters/${characterId}/checkpoints`, { method: 'DELETE', body: JSON.stringify({ id: checkpointId }) });
}

// ---------------------------------------------------------------------------
// Campaigns (plan section 6.10): a character belongs to at most one campaign.
// ---------------------------------------------------------------------------

/**
 * Wraps a section key for the campaign key ('campaign', all members) or the
 * DM public key ('campaign_gm', DM roles), with the key version it used.
 */
export async function wrapForCampaign(
  key: Uint8Array,
  characterId: string,
  section: CharacterSectionName,
  keyVersion: number,
  recipientKind: CampaignRecipientKind,
  campaign: CampaignKeys,
): Promise<{ campaignKeyVersion: number; wrappedKey: string }> {
  const ctx: KeyWrapContext = { characterId, section, keyVersion, recipientKind, recipientId: campaign.campaignId };
  if (recipientKind === 'campaign') {
    const campaignKey = campaign.keys.campaign;
    if (!campaignKey) throw new CharacterApiError(422, 'campaign keys missing');
    return { campaignKeyVersion: campaignKey.version, wrappedKey: await wrapKeyWithCampaignKey(key, ctx, campaignKey.key) };
  }
  const dmPublicKeys = campaign.state.dmPublicKeys;
  if (!dmPublicKeys || campaign.state.versions.dm === 0) throw new CharacterApiError(422, 'campaign keys missing');
  return { campaignKeyVersion: campaign.state.versions.dm, wrappedKey: await wrapKeyForDm(key, ctx, dmPublicKeys) };
}

/**
 * Assigns a complete character to a campaign. The card key is wrapped with
 * the campaign key (all members), the sheet key for the DM public key (DM
 * roles). The story stays private until the player shares it (phase 8d).
 */
export async function assignCharacter(record: CharacterRecord, campaign: CampaignKeys, identity: Identity): Promise<void> {
  const [card, sheet] = await Promise.all([
    openOwnSection(record.id, 'card', record.sections.card, identity),
    openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
  ]);
  if (!card.ok || !sheet.ok) throw new CharacterApiError(422, 'damaged');
  await assignSections(record.id, { card: card.handle, sheet: sheet.handle }, campaign);
}

/** Assigns with section keys the caller already holds (the wizard after completing) */
export async function assignSections(
  characterId: string,
  handles: { card: SectionHandle; sheet: SectionHandle },
  campaign: CampaignKeys,
): Promise<void> {
  // Callers check the keys first; reaching this is a programming error.
  if (!campaign.keys.campaign || !campaign.state.dmPublicKeys || campaign.state.versions.dm === 0) {
    throw new CharacterApiError(422, 'campaign keys missing');
  }
  const grants = [
    { section: 'card', recipientKind: 'campaign', ...(await wrapForCampaign(handles.card.key, characterId, 'card', handles.card.keyVersion, 'campaign', campaign)) },
    { section: 'sheet', recipientKind: 'campaign_gm', ...(await wrapForCampaign(handles.sheet.key, characterId, 'sheet', handles.sheet.keyVersion, 'campaign_gm', campaign)) },
  ];
  await request(`/api/characters/${characterId}/assign`, {
    method: 'POST',
    body: JSON.stringify({ campaignId: campaign.campaignId, grants }),
  });
}

/**
 * Plan section 7.9: outside its campaign, a sheet names campaign content only
 * as `former:<lineageId>` with kind and name. Returns whether the build now
 * contains such references (the character is then incomplete).
 */
export function reduceSheet(sheet: CharacterSheetSection): { sheet: CharacterSheetSection; hasFormer: boolean } {
  const { build, references } = reduceReferences(sheet.build, sheet.references);
  const hasFormer = buildRefs(build).some(isFormerRef);
  const next: CharacterSheetSection = { ...sheet, build };
  if (Object.keys(references).length > 0) next.references = references;
  else delete next.references;
  return { sheet: next, hasFormer };
}

/**
 * Re-encrypts every section with new keys (key version + 1) and leaves the
 * campaign. Used when the owner removes the character and after a DM
 * released it. `record` must carry all stored sections. Campaign references
 * in the sheet and the play state are reduced (plan section 7.9).
 */
export async function rekeyCharacter(record: CharacterRecord, identity: Identity): Promise<void> {
  const nextVersion = record.keyVersion + 1;
  const present = CHARACTER_SECTIONS.filter((section) => record.sections[section]);
  const sections = [];
  const ownerGrants = [];
  let hasFormer = false;
  for (const section of present) {
    const opened = await openOwnSection(record.id, section, record.sections[section], identity);
    if (!opened.ok) throw new CharacterApiError(422, 'damaged');
    let value: SectionValues[CharacterSectionName] = opened.value;
    if (section === 'sheet') {
      const reduced = reduceSheet(opened.value as CharacterSheetSection);
      value = reduced.sheet;
      hasFormer = reduced.hasFormer;
    }
    if (section === 'state') value = reducePlayState(opened.value as CharacterPlayState);
    const key = generateRawAesKey();
    const revision = opened.handle.revision + 1;
    const envelope = await sealSection(key, { characterId: record.id, section, keyVersion: nextVersion, revision }, value, identity.signingKeys);
    sections.push({ section, envelope });
    ownerGrants.push({
      section,
      wrappedKey: await wrapKeyForOwner(key, ownerContext(record.id, section, nextVersion, identity), identity.publicKeys),
    });
  }
  await request(`/api/characters/${record.id}/rekey`, { method: 'POST', body: JSON.stringify({ sections, ownerGrants }) });
  for (const { section, envelope } of sections) checkRevision(revisionStore, record.id, section, envelope.revision);
  if (hasFormer && record.status === 'complete') await setCharacterStatus(record.id, 'draft');
}

/** A DM role removes someone else's character from their campaign */
export async function releaseCharacter(characterId: string): Promise<void> {
  await request(`/api/characters/${characterId}/release`, { method: 'POST', body: '{}' });
}

// ---------------------------------------------------------------------------
// Portraits: compressed to WebP in the browser, then encrypted with their
// own key; the bucket only ever holds ciphertext (plan section 6.6).
// ---------------------------------------------------------------------------

/**
 * With `campaignId` (DM roles) the file belongs to the campaign, so every
 * member can fetch it (quest pictures); otherwise to the uploader.
 */
export async function uploadPortrait(webp: Blob, campaignId?: string): Promise<{ path: string; key: string }> {
  const key = generateRawAesKey();
  const encrypted = await encryptPortrait(new Uint8Array(await webp.arrayBuffer()), key);
  const form = new FormData();
  form.append('bucket', PORTRAIT_BUCKET);
  if (campaignId) form.append('campaignId', campaignId);
  form.append('file', new File([encrypted.slice().buffer], 'portrait.bin', { type: 'application/octet-stream' }));
  const { path } = await request('/api/assets/upload', { method: 'POST', body: form }, looseObject({ path: str }));
  return { path, key: bytesToBase64(key) };
}

/** Also while the page is left (`keepalive`) */
export async function deletePortrait(path: string): Promise<void> {
  await apiFetch(`/api/assets/${PORTRAIT_BUCKET}/${path}`, { method: 'DELETE', keepalive: true }).catch(() => undefined);
}

/** Downloads, decrypts and re-encrypts a portrait under a new key (duplicates; the copy of a shared picture is a file of its own); null when that fails */
export const copyPortrait = (portrait: PortraitFile, campaignId?: string): Promise<{ path: string; key: string } | null> => copyPortraitNow(portrait, campaignId).catch(() => null);

/**
 * The copy for a character that changes hands: null when there can't be one
 * (the file is gone or damaged, the storage is full). Fails when another try
 * may work, so the caller stops before anything names a file it can't use.
 */
export const copyPortraitOrRetry = (portrait: PortraitFile, campaignId?: string): Promise<{ path: string; key: string } | null> =>
  copyPortraitNow(portrait, campaignId).catch((err: unknown) => {
    if (wasRefused(err) && err.status !== 429) return null;
    throw err;
  });

async function copyPortraitNow(portrait: PortraitFile, campaignId?: string): Promise<{ path: string; key: string }> {
  const response = await apiFetch(portraitSource(portrait).url);
  if (!response.ok) throw new CharacterApiError(response.status, 'portrait');
  const stored = new Uint8Array(await response.arrayBuffer());
  const bytes = await decryptPortrait(stored, base64ToBytes(portrait.key)).catch(() => {
    throw new CharacterApiError(422, 'damaged');
  });
  const picture = pictureBlob(bytes);
  // Pictures of the campaign may be larger than portraits
  const small = portrait.shared ? (await (await import('../wiki/imageUpload')).toWebp(picture, MAX_PORTRAIT_EDGE)).blob : picture;
  return uploadPortrait(small, campaignId);
}

/**
 * Duplicates a character (plan section 6.10): the browser decrypts every
 * section, creates a new character with fresh keys and stores the copies.
 * The server sees an unrelated new character.
 */
export async function duplicateCharacter(
  source: CharacterRecord,
  identity: Identity,
  copySuffix: (name: string) => string,
): Promise<{ id: string; publicId: string; handles: Partial<Record<CharacterSectionName, SectionHandle>> }> {
  const [card, sheet, story] = await Promise.all([
    openOwnSection(source.id, 'card', source.sections.card, identity),
    openOwnSection(source.id, 'sheet', source.sections.sheet, identity),
    openOwnSection(source.id, 'story', source.sections.story, identity),
  ]);
  if ((source.sections.card && !card.ok) || (source.sections.sheet && !sheet.ok) || (source.sections.story && !story.ok)) {
    throw new CharacterApiError(422, 'damaged');
  }

  const created = await createCharacter();
  const handles: Partial<Record<CharacterSectionName, SectionHandle>> = {};
  if (card.ok) {
    const copied = card.value.portrait ? await copyPortrait(card.value.portrait) : null;
    // The copy keeps the chosen square
    const portrait = copied && card.value.portrait?.crop ? { ...copied, crop: card.value.portrait.crop } : copied;
    const value: CharacterCardSection = { ...card.value, name: copySuffix(card.value.name).slice(0, LIMITS.name), portrait };
    handles.card = await saveSection(created.id, 'card', value, newSectionHandle(created.keyVersion), identity);
  }
  // The copy belongs to no campaign: campaign references are reduced
  const reduced = sheet.ok ? reduceSheet(sheet.value) : null;
  if (reduced) handles.sheet = await saveSection(created.id, 'sheet', reduced.sheet, newSectionHandle(created.keyVersion), identity);
  if (story.ok) handles.story = await saveSection(created.id, 'story', story.value, newSectionHandle(created.keyVersion), identity);
  if (source.status === 'complete' && card.ok && reduced && !reduced.hasFormer) await setCharacterStatus(created.id, 'complete');
  return { id: created.id, publicId: created.publicId, handles };
}

const campaignPlayersWire = looseObject({
  members: arr(obj({ id: str, name: str, role: narrowed(toCampaignRole), deputy: bool, avatarUrl: nullable(str) })),
  records: arr(campaignCharacterRecordWire),
});

/** Members (names and roles) and every character of the campaign (cards readable by members, sections granted to the reader) */
export function fetchCampaignPlayers(campaignId: string): Promise<{ members: CampaignPlayer[]; records: CampaignCharacterRecord[] }> {
  return request(`/api/campaigns/${campaignId}/characters?players=1`, { method: 'GET' }, campaignPlayersWire);
}

/** Every character of the campaign (cards readable by members, sections granted to the reader) */
export async function fetchCampaignRecords(campaignId: string): Promise<CampaignCharacterRecord[]> {
  return (await fetchCampaignPlayers(campaignId)).records;
}

const outlineWire = looseObject({ characters: arr(obj({ id: str, status: narrowed(toCharacterStatus), keyVersion: int, card: int, sheet: int, state: int })) });

/** Status and revisions of the campaign's characters: whether an open page has the newest */
export async function fetchCharacterOutline(campaignId: string): Promise<CharacterOutline[]> {
  return (await request(`/api/campaigns/${campaignId}/characters?outline=1`, { method: 'GET' }, outlineWire)).characters;
}

/** The caller's own characters with owner grants */
export async function fetchOwnCharacters(): Promise<CharacterRecord[]> {
  return (await request('/api/characters', { method: 'GET' }, looseObject({ records: arr(characterRecordWire) }))).records;
}

/** The same with their cards alone, for pages that only name them */
export async function fetchOwnCards(): Promise<CharacterRecord[]> {
  return (await request('/api/characters?only=card', { method: 'GET' }, looseObject({ records: arr(characterRecordWire) }))).records;
}

/** Approvals of a character */
export async function fetchApprovals(characterId: string): Promise<ApprovalRecord[]> {
  return (await request(`/api/characters/${characterId}/approvals`, { method: 'GET' }, looseObject({ approvals: arr(approvalRecordWire) }))).approvals;
}

/** One character of the campaign as the review page shows it */
export async function fetchCampaignCharacter(campaignId: string, publicId: string): Promise<CampaignCharacterRecord> {
  const url = `/api/campaigns/${campaignId}/characters?character=${encodeURIComponent(publicId)}`;
  return (await request(url, { method: 'GET' }, looseObject({ record: campaignCharacterRecordWire }))).record;
}

/** One character of the campaign with its play state alone, for DM roles */
export async function fetchCampaignState(campaignId: string, publicId: string): Promise<CampaignCharacterRecord> {
  const url = `/api/campaigns/${campaignId}/characters?character=${encodeURIComponent(publicId)}&state=1`;
  return (await request(url, { method: 'GET' }, looseObject({ record: campaignCharacterRecordWire }))).record;
}

/** The character lists of the campaign workspace */
export function fetchCampaignCharacterLists(campaignId: string): Promise<CampaignCharacterLists> {
  return request(
    `/api/campaigns/${campaignId}/characters`,
    { method: 'GET' },
    looseObject({ own: arr(characterRecordWire), ownApprovals: record(arr(approvalRecordWire)), others: arr(campaignCharacterRecordWire) }, { approvalsUnread: trueWire, untouched: arr(str) }),
  );
}
