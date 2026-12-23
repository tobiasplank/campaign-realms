/**
 * Opening sealed inventory entries (package S5 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-4): two unwraps, two
 * signature checks and a decryption take about 4 ms per entry on a computer
 * and four times as long on a phone, so ledgers are opened in workers
 * (`inventory.worker.ts`, started by `inventoryWorkers.ts`) and only a few
 * entries on the page itself.
 */
import { InventoryCryptoError, openInventoryChange, unwrapInventoryKey, type InventoryContext, type InventoryRecipient, type SealedInventoryChange } from '../crypto/inventory';
import type { HybridPrivateKeys, SigningPublicKeys } from '../crypto/types';
import { arr, int, obj, str, type Parser } from '../api/wire';
import { isObject } from '../validate';

/** One entry with everything needed to open it, except the reader's private keys */
export interface OpenTask {
  ctx: InventoryContext;
  recipient: InventoryRecipient;
  /** DM key version the wrap is bound to */
  keyVersion: number;
  wrappedKey: string;
  sealed: SealedInventoryChange;
  author: SigningPublicKeys;
}

/** `wrap`: the wrapped key doesn't open; the others as `InventoryCryptoError` names them */
export const OPEN_PROBLEMS = ['wrap', 'signature-invalid', 'decrypt-failed'] as const;
export type OpenProblem = (typeof OPEN_PROBLEMS)[number];
/** `value` is untrusted JSON until `parseInventoryChange` read it */
export type OpenResult = { ok: true; value: unknown } | { ok: false; problem: OpenProblem };

const problemOf = (value: unknown): OpenProblem => OPEN_PROBLEMS.find((problem) => problem === value) ?? 'decrypt-failed';

export async function openTask(task: OpenTask, privateKeys: HybridPrivateKeys): Promise<OpenResult> {
  let key: Uint8Array;
  try {
    key = await unwrapInventoryKey(task.wrappedKey, task.ctx, task.recipient, task.keyVersion, privateKeys);
  } catch {
    return { ok: false, problem: 'wrap' };
  }
  try {
    return { ok: true, value: await openInventoryChange(key, task.ctx, task.sealed, task.author) };
  } catch (err) {
    return { ok: false, problem: problemOf(err instanceof InventoryCryptoError ? err.message : null) };
  }
}

const recipientWire: Parser<InventoryRecipient> = (value, path) => (value === 'dm' || value === 'owner' ? value : obj({ member: str })(value, path));

/** What a worker gets: entries and the private keys that open them */
export const openBatchWire = obj({
  tasks: arr(
    obj({
      ctx: obj({ campaignId: str, holder: str }),
      recipient: recipientWire,
      keyVersion: int,
      wrappedKey: str,
      sealed: obj({ iv: str, ciphertext: str, signature: str }),
      author: obj({ ed25519PublicKey: str, mldsaPublicKey: str }),
    }),
  ),
  privateKeys: obj({ x25519PrivateKey: str, mlkemSecretKey: str }),
});
export type OpenBatch = ReturnType<typeof openBatchWire>;

/** The worker's answer for `count` entries; null when it isn't one */
export function parseOpenResults(value: unknown, count: number): OpenResult[] | null {
  if (!Array.isArray(value) || value.length !== count) return null;
  const results: OpenResult[] = [];
  for (const item of value) {
    if (!isObject(item) || typeof item.ok !== 'boolean') return null;
    results.push(item.ok ? { ok: true, value: item.value } : { ok: false, problem: problemOf(item.problem) });
  }
  return results;
}
