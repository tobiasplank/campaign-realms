/**
 * Browser side of encrypted characters (plan sections 6.3 to 6.10):
 * section keys, sealing and opening sections, the API calls and portraits.
 *
 * Every section has its own random AES-256 key, wrapped for the owner in
 * `character_key_grants`. Opening a section verifies the owner's signature
 * before decrypting, then the strict parsers from the rules engine run; a
 * section that fails any step is reported as damaged, never shown in part.
 */
import { generateRawAesKey } from '../crypto/aes';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import { openSection, sealSection, type CharacterSectionName, type SectionEnvelope } from '../crypto/characterSections';
import { checkRevision, localStorageRevisionStore } from '../crypto/revisionGuard';
import { decryptPortrait, encryptPortrait, unwrapKeyForOwner, wrapKeyForOwner, type KeyWrapContext } from '../crypto/keyWrap';
import { LIMITS, parseCharacterCard, parseCharacterSheet, parseCharacterStory } from '../rules/srd521/parse';
import type { CharacterCardSection, CharacterSheetSection, CharacterStorySection } from '../rules/srd521/parse';
import type { Identity } from '../crypto/identity';
import type { CharacterRecord, CharacterStatus, StoredSection } from './wire';

export interface SectionValues {
  card: CharacterCardSection;
  sheet: CharacterSheetSection;
  story: CharacterStorySection;
}

const PARSERS: { [S in CharacterSectionName]: (value: unknown) => SectionValues[S] | null } = {
  card: parseCharacterCard,
  sheet: parseCharacterSheet,
  story: parseCharacterStory,
};

/** Key and revision of a section the browser holds open */
export interface SectionHandle {
  key: Uint8Array;
  keyVersion: number;
  /** Last stored revision, 0 when the section doesn't exist yet */
  revision: number;
}

export type OpenResult<S extends CharacterSectionName> =
  | { ok: true; value: SectionValues[S]; handle: SectionHandle; rollback: boolean }
  | { ok: false; reason: 'missing' | 'damaged' };

/** Error with the server's translated message (413 quota, 429 rate limit, 409 conflict) */
export class CharacterApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const revisionStore = localStorageRevisionStore();

function ownerContext(characterId: string, section: CharacterSectionName, keyVersion: number, identity: Identity): KeyWrapContext {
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
): Promise<OpenResult<S>> {
  if (!stored) return { ok: false, reason: 'missing' };
  if (!stored.wrappedKey) return { ok: false, reason: 'damaged' };
  const { envelope } = stored;
  try {
    const key = await unwrapKeyForOwner(stored.wrappedKey, ownerContext(characterId, section, envelope.keyVersion, identity), identity.privateKeys);
    const opened = await openSection(
      key,
      { characterId, section, keyVersion: envelope.keyVersion, revision: envelope.revision },
      envelope,
      identity.publicKeys,
    );
    const value = PARSERS[section](opened.value);
    if (!value) return { ok: false, reason: 'damaged' };
    // Recorded only after the signature was verified (revisionGuard.ts)
    const rollback = checkRevision(revisionStore, characterId, section, envelope.revision) === 'rollback';
    return { ok: true, value, handle: { key, keyVersion: envelope.keyVersion, revision: envelope.revision }, rollback };
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...init.headers },
  });
  const body = (await response.json().catch(() => ({}))) as { error?: string } & T;
  if (!response.ok) throw new CharacterApiError(response.status, body.error ?? response.statusText);
  return body;
}

export async function createCharacter(): Promise<{ id: string; publicId: string; keyVersion: number }> {
  return request('/api/characters', { method: 'POST', body: '{}' });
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
  await request(`/api/characters/${characterId}/sections/${section}`, {
    method: 'PUT',
    body: JSON.stringify({ envelope, ...(wrappedKey ? { wrappedKey } : {}) }),
  });
  checkRevision(revisionStore, characterId, section, revision);
  return { ...handle, revision };
}

export async function setCharacterStatus(characterId: string, status: CharacterStatus): Promise<void> {
  await request(`/api/characters/${characterId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

export async function deleteCharacter(characterId: string, media: string[]): Promise<void> {
  await request(`/api/characters/${characterId}`, { method: 'DELETE', body: JSON.stringify({ media }) });
}

export async function deleteOlderVersions(characterId: string): Promise<number> {
  const body = await request<{ deleted: number }>(`/api/characters/${characterId}/revisions`, { method: 'DELETE' });
  return body.deleted;
}

// ---------------------------------------------------------------------------
// Portraits: compressed to WebP in the browser, then encrypted with their
// own key; the bucket only ever holds ciphertext (plan section 6.6).
// ---------------------------------------------------------------------------

const PORTRAIT_BUCKET = 'character-avatars';
/** Upper bound of a decrypted portrait before it is decoded */
const MAX_PORTRAIT_BYTES = 512 * 1024;
const MAX_PORTRAIT_EDGE = 1024;

export async function uploadPortrait(webp: Blob): Promise<{ path: string; key: string }> {
  const key = generateRawAesKey();
  const encrypted = await encryptPortrait(new Uint8Array(await webp.arrayBuffer()), key);
  const form = new FormData();
  form.append('bucket', PORTRAIT_BUCKET);
  form.append('file', new File([encrypted.slice().buffer], 'portrait.bin', { type: 'application/octet-stream' }));
  const response = await fetch('/api/assets/upload', { method: 'POST', body: form });
  const body = (await response.json().catch(() => ({}))) as { path?: string; error?: string };
  if (!response.ok || !body.path) throw new CharacterApiError(response.status, body.error ?? response.statusText);
  return { path: body.path, key: bytesToBase64(key) };
}

export async function deletePortrait(path: string): Promise<void> {
  await fetch(`/api/assets/${PORTRAIT_BUCKET}/${path}`, { method: 'DELETE' }).catch(() => undefined);
}

/**
 * Downloads and decrypts a portrait; returns an object URL of a WebP blob,
 * or null when the file is missing, damaged or not a reasonable image.
 */
export async function loadPortraitUrl(portrait: { path: string; key: string }): Promise<string | null> {
  try {
    const response = await fetch(`/api/assets/${PORTRAIT_BUCKET}/${portrait.path}`);
    if (!response.ok) return null;
    const encrypted = new Uint8Array(await response.arrayBuffer());
    if (encrypted.length > MAX_PORTRAIT_BYTES + 64) return null;
    const bytes = await decryptPortrait(encrypted, base64ToBytes(portrait.key));
    const blob = new Blob([bytes.slice().buffer], { type: 'image/webp' });
    const bitmap = await createImageBitmap(blob);
    const fits = bitmap.width <= MAX_PORTRAIT_EDGE && bitmap.height <= MAX_PORTRAIT_EDGE;
    bitmap.close();
    return fits ? URL.createObjectURL(blob) : null;
  } catch {
    return null;
  }
}

/** Downloads, decrypts and re-encrypts a portrait under a new key (duplicates) */
export async function copyPortrait(portrait: { path: string; key: string }): Promise<{ path: string; key: string } | null> {
  try {
    const response = await fetch(`/api/assets/${PORTRAIT_BUCKET}/${portrait.path}`);
    if (!response.ok) return null;
    const bytes = await decryptPortrait(new Uint8Array(await response.arrayBuffer()), base64ToBytes(portrait.key));
    return await uploadPortrait(new Blob([bytes.slice().buffer], { type: 'image/webp' }));
  } catch {
    return null;
  }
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
): Promise<{ id: string; publicId: string }> {
  const [card, sheet, story] = await Promise.all([
    openOwnSection(source.id, 'card', source.sections.card, identity),
    openOwnSection(source.id, 'sheet', source.sections.sheet, identity),
    openOwnSection(source.id, 'story', source.sections.story, identity),
  ]);
  if ((source.sections.card && !card.ok) || (source.sections.sheet && !sheet.ok) || (source.sections.story && !story.ok)) {
    throw new CharacterApiError(422, 'damaged');
  }

  const created = await createCharacter();
  if (card.ok) {
    const portrait = card.value.portrait ? await copyPortrait(card.value.portrait) : null;
    const value: CharacterCardSection = { ...card.value, name: copySuffix(card.value.name).slice(0, LIMITS.name), portrait };
    await saveSection(created.id, 'card', value, newSectionHandle(created.keyVersion), identity);
  }
  if (sheet.ok) await saveSection(created.id, 'sheet', sheet.value, newSectionHandle(created.keyVersion), identity);
  if (story.ok) await saveSection(created.id, 'story', story.value, newSectionHandle(created.keyVersion), identity);
  if (source.status === 'complete' && card.ok && sheet.ok) await setCharacterStatus(created.id, 'complete');
  return created;
}
