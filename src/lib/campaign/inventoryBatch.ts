/**
 * What the worker that opens inventory entries gets (`inventory.worker.ts`).
 * Apart from `inventoryOpen.ts`, because only the worker checks it and every
 * campaign page would load it.
 */
import { arr, int, obj, str, type Parser } from '../api/wire';
import type { InventoryRecipient } from '../crypto/inventory';
import { signerWire } from '../crypto/signerWire';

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
      author: signerWire,
    }),
  ),
  privateKeys: obj({ x25519PrivateKey: str, mlkemSecretKey: str }),
});
export type OpenBatch = ReturnType<typeof openBatchWire>;
