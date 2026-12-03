/**
 * Transport format of character data between browser, API routes and
 * PostgREST.
 *
 * - The browser sends and receives base64 (the section envelope from
 *   src/lib/crypto/characterSections.ts, wrapped keys).
 * - PostgREST reads and writes bytea columns as `\x<hex>` strings.
 *
 * The functions here convert between both and are shared by the API routes
 * and the server-side page loaders. They never see plaintext.
 */
import { CHARACTER_SECTIONS, parseSectionEnvelope, type CharacterSectionName, type SectionEnvelope } from '../crypto/characterSections';

/** Request bodies of section writes (plan section 6.6): 256 KiB ciphertext in base64 plus signature and key */
export const MAX_SECTION_BODY_BYTES = 300_000;

/** Wrapped section keys: hybrid KEM output is about 1.2 KB (database limit 2048 bytes) */
export const MAX_WRAPPED_KEY_BYTES = 2048;

export const CHARACTER_STATUSES = ['draft', 'complete'] as const;
export type CharacterStatus = (typeof CHARACTER_STATUSES)[number];

export const toCharacterStatus = (value: unknown): CharacterStatus | null =>
  (CHARACTER_STATUSES as readonly unknown[]).includes(value) ? (value as CharacterStatus) : null;

export const toCharacterSection = (value: unknown): CharacterSectionName | null =>
  (CHARACTER_SECTIONS as readonly unknown[]).includes(value) ? (value as CharacterSectionName) : null;

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const BYTEA_HEX = /^\\x(?:[0-9a-f]{2})*$/i;

function base64ToBinary(value: string): string {
  return typeof atob === 'function' ? atob(value) : Buffer.from(value, 'base64').toString('binary');
}

function binaryToBase64(value: string): string {
  return typeof btoa === 'function' ? btoa(value) : Buffer.from(value, 'binary').toString('base64');
}

/** Base64 to the PostgREST bytea input format */
export function base64ToBytea(value: string): string {
  const binary = base64ToBinary(value);
  let hex = '\\x';
  for (let index = 0; index < binary.length; index++) hex += binary.charCodeAt(index).toString(16).padStart(2, '0');
  return hex;
}

/** PostgREST bytea output (`\x...`) to base64; null when malformed */
export function byteaToBase64(value: unknown): string | null {
  if (typeof value !== 'string' || !BYTEA_HEX.test(value)) return null;
  let binary = '';
  for (let index = 2; index < value.length; index += 2) binary += String.fromCharCode(parseInt(value.slice(index, index + 2), 16));
  return binaryToBase64(binary);
}

/** Decoded length of canonical base64 within 1..maxBytes, or null */
export function base64ByteLength(value: unknown, maxBytes: number): number | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > Math.ceil(maxBytes / 3) * 4 || !BASE64.test(value)) {
    return null;
  }
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const length = (value.length / 4) * 3 - padding;
  return length >= 1 && length <= maxBytes ? length : null;
}

export const isWrappedKey = (value: unknown): value is string => base64ByteLength(value, MAX_WRAPPED_KEY_BYTES) !== null;

/** A stored section as the browser receives it, with the owner's wrapped key */
export interface StoredSection {
  envelope: SectionEnvelope;
  /** Owner grant of the section's key version (base64), null when missing */
  wrappedKey: string | null;
}

/** Plaintext metadata plus the stored sections of one character */
export interface CharacterRecord {
  id: string;
  publicId: string;
  status: CharacterStatus;
  keyVersion: number;
  campaignId: string | null;
  rekeyRequired: boolean;
  updatedAt: string;
  sections: Partial<Record<CharacterSectionName, StoredSection>>;
}

/** Row of character_sections (bytea columns as PostgREST returns them) */
export interface SectionRow {
  section: string;
  key_version: number;
  revision: number;
  iv: string;
  ciphertext: string;
  owner_signature: string;
}

export function sectionRowToEnvelope(row: SectionRow): SectionEnvelope | null {
  const iv = byteaToBase64(row.iv);
  const ct = byteaToBase64(row.ciphertext);
  const sig = byteaToBase64(row.owner_signature);
  if (!iv || !ct || !sig) return null;
  return parseSectionEnvelope({ v: 1, iv, ct, sig, keyVersion: row.key_version, revision: row.revision });
}

export function envelopeToSectionColumns(envelope: SectionEnvelope) {
  return {
    key_version: envelope.keyVersion,
    revision: envelope.revision,
    iv: base64ToBytea(envelope.iv),
    ciphertext: base64ToBytea(envelope.ct),
    owner_signature: base64ToBytea(envelope.sig),
  };
}

export type BodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413 };

/**
 * Reads a JSON body with a size limit, checked before parsing: the declared
 * length first, then the bytes actually received.
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<BodyResult> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413 };
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400 };
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return { ok: false, status: 413 };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400 };
  }
}
