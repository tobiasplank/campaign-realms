/**
 * The server's part in keeping what former members signed readable (plan
 * documentation/20261225_plan_account_deletion.md, section 9): checks every
 * signature once while the keys are still there, takes the DMs' confirmations
 * and hands out what readers need to judge a row. Service role only; callers
 * check the caller's rights first.
 */
import { errorCode, logApiError } from '../api/errors';
import { idChunks } from '../api/paging';
import { byteaToBase64, type CharacterPerson } from '../characters/wire';
import { base64ToBytes } from '../crypto/encoding';
import { hashMessage, ORIGIN_STATES, verifyOriginSignature, type Origin, type OriginState } from '../crypto/formerMembers';
import { verifyHybrid } from '../crypto/signing';
import type { SigningPublicKeys } from '../crypto/types';
import type { ServiceClient } from '../storage/media';
import { formerRowsOf, refOf, rowKey, signedRowOf, type FormerRow, type OriginInput } from './rows';

/** Rows checked in one step; up to 256 KiB each */
const CHECK_ROWS = 50;

/** Lets other requests through: one signature takes about 5 ms */
const pause = () => new Promise((resolve) => setImmediate(resolve));

/** Public signing keys and names, also of accounts that are deleted but still have their keys */
export async function readSigners(service: ServiceClient, ids: readonly (string | null)[]): Promise<Map<string, CharacterPerson> | null> {
  const people = new Map<string, CharacterPerson>();
  for (const chunk of idChunks([...new Set(ids.filter((id) => id !== null))])) {
    const { data, error } = await service.from('profiles').select('id, display_name, username, public_key_ed25519, public_key_mldsa, deleted_at').in('id', chunk);
    if (error) {
      logApiError('closing', 'Reading signing keys failed', error);
      return null;
    }
    for (const row of data) {
      const signingKeys: SigningPublicKeys | null = row.public_key_ed25519 && row.public_key_mldsa ? { ed25519PublicKey: row.public_key_ed25519, mldsaPublicKey: row.public_key_mldsa } : null;
      people.set(row.id, { id: row.id, name: row.deleted_at ? '' : row.display_name || row.username, signingKeys });
    }
  }
  return people;
}

const hashOf = async (row: FormerRow): Promise<string> => (row.target === 'approval' ? (row.sheetHash ?? '') : hashMessage(base64ToBytes(row.ciphertext ?? '')));

const stored = async (row: FormerRow, state: OriginState, messageHash: string | null, signature?: string) => ({
  target: row.target,
  id: row.id,
  section: row.section,
  revision: row.target === 'content' || row.target === 'section' ? row.revision : null,
  contentHash: await hashOf(row),
  state,
  messageHash,
  ...(signature ? { signature } : {}),
});

/** What the server says about a row whose author's keys are still there */
export async function judgeRow(row: FormerRow, keys: SigningPublicKeys | null): Promise<{ state: 'unconfirmed' | 'damaged'; messageHash: string | null }> {
  const signed = signedRowOf(row);
  const right = signed !== null && keys !== null && signed.signature !== '' && verifyHybrid(signed.domain, signed.message, base64ToBytes(signed.signature), keys);
  return right ? { state: 'unconfirmed', messageHash: await hashMessage(signed.message) } : { state: 'damaged', messageHash: null };
}

/**
 * Checks every row of deleted accounts nobody checked yet. False when
 * something is left; the next run goes on there. A row without keys to check
 * it with is damaged, but keys that could not be read say nothing.
 */
export async function checkFormerRows(service: ServiceClient): Promise<boolean> {
  for (;;) {
    const { data, error } = await service.rpc('former_rows_to_check', { p_limit: CHECK_ROWS });
    if (error) {
      logApiError('closing', 'Reading the rows to check failed', error);
      return false;
    }
    const rows = formerRowsOf(data);
    if (rows.length === 0) return true;
    const people = await readSigners(service, rows.map((row) => row.authorId));
    if (!people) return false;
    const results = [];
    for (const row of rows) {
      const verdict = await judgeRow(row, people.get(row.authorId ?? '')?.signingKeys ?? null);
      results.push(await stored(row, verdict.state, verdict.messageHash));
      await pause();
    }
    const saved = await service.rpc('save_former_origins', { p_rows: results });
    if (saved.error) {
      logApiError('closing', 'Storing the checks failed', saved.error);
      return false;
    }
    // Rows that changed meanwhile come again; when none could be stored the same ones would, for ever
    if (saved.data === 0) return false;
  }
}

/** The rows a DM's browser may confirm (`vouch`: speak for without the author's key), or null when reading failed */
export async function rowsToConfirm(service: ServiceClient, campaignId: string, limit: number, vouch: boolean, ids?: readonly string[]): Promise<FormerRow[] | null> {
  const { data, error } = await service.rpc('former_rows_to_confirm', { p_campaign_id: campaignId, p_limit: limit, p_vouch: vouch, ...(ids ? { p_ids: [...ids] } : {}) });
  if (error) {
    logApiError('closing', 'Reading the rows to confirm failed', error);
    return null;
  }
  return formerRowsOf(data);
}

/**
 * Whether the row still proves itself by what stands on it: the author's own
 * signature, or the confirmation of a DM who has left since. A row nobody
 * confirmed in time has neither left; there a DM vouches.
 */
export async function provesItself(row: FormerRow, people: ReadonlyMap<string, CharacterPerson>): Promise<string | null> {
  const signed = signedRowOf(row);
  const ref = refOf(row);
  if (!signed || !ref) return null;
  const messageHash = await hashMessage(signed.message);
  if (row.state === 'unconfirmed') {
    const keys = row.authorId ? people.get(row.authorId)?.signingKeys : null;
    return keys && signed.signature && verifyHybrid(signed.domain, signed.message, base64ToBytes(signed.signature), keys) ? messageHash : null;
  }
  if (row.state !== 'confirmed' && row.state !== 'vouched') return null;
  const keys = row.confirmedBy ? people.get(row.confirmedBy)?.signingKeys : null;
  return keys && row.confirmedSignature && row.messageHash === messageHash && verifyOriginSignature(ref, row.state, messageHash, row.confirmedSignature, keys) ? messageHash : null;
}

export type ConfirmResult = { ok: true; count: number } | { ok: false; error: { code?: string | null; message?: string | null; details?: string | null } | 'load' | 'signature' };

/** Stores what a DM signed, after checking both the old and the new signature */
export async function confirmRows(service: ServiceClient, campaignId: string, userId: string, inputs: readonly OriginInput[]): Promise<ConfirmResult> {
  const wanted = new Map(inputs.map((input) => [rowKey(input), input]));
  const ids = [...new Set(inputs.map((input) => input.id))];
  const vouched = inputs.some((input) => input.statement === 'vouched');
  const lists = await Promise.all([rowsToConfirm(service, campaignId, 500, false, ids), vouched ? rowsToConfirm(service, campaignId, 500, true, ids) : []]);
  const rows = lists.flatMap((list) => list ?? []);
  const people = lists.includes(null) ? null : await readSigners(service, [userId, ...rows.flatMap((row) => [row.authorId, row.confirmedBy])]);
  if (!people) return { ok: false, error: 'load' };
  const own = people.get(userId)?.signingKeys;
  const results = [];
  for (const row of rows) {
    const input = wanted.get(rowKey(row));
    const ref = refOf(row);
    if (!input || !ref) continue;
    const open = row.authorId === null && row.state === 'unconfirmed';
    const messageHash = open ? row.messageHash : await provesItself(row, people);
    if (!own || !messageHash || !verifyOriginSignature(ref, input.statement, messageHash, input.signature, own)) return { ok: false, error: 'signature' };
    results.push(await stored(row, input.statement, messageHash, input.signature));
    await pause();
  }
  // Confirmed by another DM meanwhile, or deleted
  if (results.length === 0) return { ok: true, count: 0 };
  const { data, error } = await service.rpc('save_former_origins', { p_rows: results, p_confirmed_by: userId });
  return error ? { ok: false, error } : { ok: true, count: data };
}

/** The rows a loader hands out; it asks only for those */
export type OriginColumn = 'content_id' | 'entry_id' | 'approval_id' | 'character_id';

export class OriginsUnreadError extends Error {}

/**
 * What the server and the DMs say about the given rows, by `<id>` or
 * `<id>|<section>|<revision>`. Throws when it can't be read: without it a
 * confirmed row would look like one nobody confirmed.
 */
export async function loadOrigins(service: ServiceClient | null, column: OriginColumn, ids: readonly string[]): Promise<Map<string, Origin>> {
  const origins = new Map<string, Origin>();
  if (ids.length === 0) return origins;
  if (!service) throw new OriginsUnreadError();
  const pages = await Promise.all(
    // A row of content comes with an origin per version
    idChunks([...new Set(ids)], 25).map((chunk) =>
      service.from('former_member_origins').select('campaign_id, content_id, entry_id, approval_id, character_id, section, revision, state, message_hash, confirmed_by, signature').in(column, chunk),
    ),
  );
  const failed = pages.find((page) => page.error);
  if (failed) {
    console.error('[closing] Reading origins failed:', errorCode(failed.error));
    throw new OriginsUnreadError();
  }
  const rows = pages.flatMap((page) => page.data ?? []);
  if (rows.length === 0) return origins;
  const people = await readSigners(service, rows.map((row) => row.confirmed_by));
  if (!people) throw new OriginsUnreadError();
  for (const row of rows) {
    const state = ORIGIN_STATES.find((entry) => entry === row.state);
    const id = row[column];
    // Without a campaign no DM can have spoken for the row; what the server found right still opens for its owner
    if (!state || !id || (!row.campaign_id && state !== 'unconfirmed')) continue;
    origins.set(originKey(id, row.section, row.revision), {
      state,
      campaignId: row.campaign_id ?? '',
      messageHash: byteaToBase64(row.message_hash),
      signature: byteaToBase64(row.signature),
      by: row.confirmed_by ? (people.get(row.confirmed_by) ?? null) : null,
    });
  }
  return origins;
}

export const originKey = (id: string, section: string | null, revision: number | null): string => [id, section ?? '', revision ?? ''].join('|');
