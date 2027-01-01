/**
 * The confirmations a DM's browser gives for what former members signed (plan
 * documentation/20261225_plan_account_deletion.md, section 9). A file of its
 * own, because only it needs the code for signatures.
 */
import { fetchWire } from '../api/client';
import { arr, looseObject, nullable, num, record } from '../api/wire';
import { base64ToBytes } from '../crypto/encoding';
import { hashMessage, signOrigin, verifyOriginSignature, type OriginStatement } from '../crypto/formerMembers';
import { loadIdentityState } from '../crypto/identity';
import { cryptoMemoryStore } from '../crypto/memoryStore';
import { verifyHybrid } from '../crypto/signing';
import { freeTurn } from '../crypto/turns';
import type { SigningPrivateKeys, SigningPublicKeys } from '../crypto/types';
import { ServerMessageError } from '../ui/serverMessage';
import { CONFIRM_GROUPS, formerRowWire, refOf, signedRowOf, signingKeysWire, type FormerRow, type OriginInput } from './rows';

const failure = (status: number, message: string | undefined) => new ServerMessageError(message ?? '', status);

export interface OpenConfirmations {
  rows: FormerRow[];
  signers: Record<string, SigningPublicKeys | null>;
}

/** The next rows to confirm; with `ids` instead those of them that only a DM's own word is left for */
export async function fetchConfirmations(campaignId: string, ids?: readonly string[]): Promise<OpenConfirmations> {
  const params = new URLSearchParams(ids ? { vouch: ids.join(',') } : {});
  return fetchWire(`/api/campaigns/${campaignId}/origins?${params}`, undefined, looseObject({ rows: arr(formerRowWire), signers: record(nullable(signingKeysWire)) }), failure);
}

const input = (row: FormerRow, statement: OriginStatement, messageHash: string, keys: SigningPrivateKeys): OriginInput | null => {
  const ref = refOf(row);
  return ref && { target: ref.target, id: ref.id, section: ref.section, revision: ref.revision, statement, signature: signOrigin(ref, statement, messageHash, keys) };
};

/**
 * Signs what this browser finds right by itself: the author's signature, or
 * the confirmation of a DM who left since. What doesn't check out is left to
 * the server's own check. A transfer is confirmed with both sides or not at all.
 */
export async function confirmationsFor({ rows, signers }: OpenConfirmations, keys: SigningPrivateKeys): Promise<OriginInput[]> {
  const answers = new Map<FormerRow, OriginInput>();
  for (const row of rows) {
    const signed = signedRowOf(row);
    const ref = refOf(row);
    if (!signed || !ref) continue;
    await freeTurn();
    const messageHash = await hashMessage(signed.message);
    let statement: OriginStatement | null = null;
    if (row.state === 'unconfirmed') {
      const author = row.authorId ? signers[row.authorId] : null;
      if (author && signed.signature && verifyHybrid(signed.domain, signed.message, base64ToBytes(signed.signature), author)) statement = 'confirmed';
    } else if (row.state === 'confirmed' || row.state === 'vouched') {
      const former = row.confirmedBy ? signers[row.confirmedBy] : null;
      if (former && row.confirmedSignature && row.messageHash === messageHash && verifyOriginSignature(ref, row.state, messageHash, row.confirmedSignature, former)) statement = row.state;
    }
    const answer = statement && input(row, statement, messageHash, keys);
    if (answer) answers.set(row, answer);
  }
  return wholeTransfers(rows, answers);
}

/** A transfer goes with both sides or not at all */
function wholeTransfers(rows: readonly FormerRow[], answers: ReadonlyMap<FormerRow, OriginInput>): OriginInput[] {
  const broken = new Set(rows.filter((row) => row.distributionId && !answers.has(row)).map((row) => row.distributionId));
  return [...answers].flatMap(([row, answer]) => (row.distributionId && broken.has(row.distributionId) ? [] : [answer]));
}

/** A DM's own word for rows nobody confirmed in time; `seen`: hashes of what the DM had in front of them */
export async function vouchersFor(rows: readonly FormerRow[], keys: SigningPrivateKeys, seen: ReadonlySet<string>): Promise<OriginInput[]> {
  const answers = new Map<FormerRow, OriginInput>();
  for (const row of rows) {
    const signed = signedRowOf(row);
    if (!signed || row.state !== 'unconfirmed') continue;
    const messageHash = await hashMessage(signed.message);
    const answer = messageHash === row.messageHash && seen.has(messageHash) ? input(row, 'vouched', messageHash, keys) : null;
    if (answer) answers.set(row, answer);
  }
  return wholeTransfers(rows, answers);
}

export const sendConfirmations = async (campaignId: string, rows: readonly OriginInput[]): Promise<number> =>
  (await fetchWire(`/api/campaigns/${campaignId}/origins`, { method: 'POST', body: JSON.stringify({ rows }) }, looseObject({ count: num }), failure)).count;

/**
 * The signed-in DM vouches for these rows as the page shows them. Returns how
 * many stay open: they changed meanwhile, or the other side of a transfer was
 * not shown.
 */
export async function vouchFor(campaignId: string, rows: readonly { id: string; seen?: string }[]): Promise<number> {
  const state = await loadIdentityState(cryptoMemoryStore.getUserId() ?? '');
  if (state.state !== 'unlocked') throw new Error('vault locked');
  const seen = new Set(rows.flatMap((row) => row.seen ?? []));
  const ids = [...new Set(rows.map((row) => row.id))];
  const open = new Set<string>();
  for (let from = 0; from < ids.length; from += CONFIRM_GROUPS) {
    const group = ids.slice(from, from + CONFIRM_GROUPS);
    // A sheet has several rows under one id, so one answer may not hold them all
    for (;;) {
      const { rows: left } = await fetchConfirmations(campaignId, group);
      const answers = await vouchersFor(left, state.identity.signingKeys, seen);
      if (answers.length > 0 && (await sendConfirmations(campaignId, answers)) > 0) continue;
      for (const row of left) if (group.includes(row.id)) open.add(row.id);
      break;
    }
  }
  return open.size;
}
