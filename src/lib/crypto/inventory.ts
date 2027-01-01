/**
 * Encryption of inventory changes (phase P2c, see src/lib/campaign/inventory.ts).
 *
 * One fresh AES key per entry, wrapped for the campaign's DM keypair and for
 * the readers of its holder: the owner of a character, or each member of a
 * party storage. The author signs the ciphertext. Key and data are bound to
 * campaign and holder, so the server can't move an entry to another holder;
 * copies of an entry carry the same change id and count once.
 */
import { isSignedBy, type Signer } from './formerMembers';
import { decryptAesGcm, encryptAesGcm } from './aes';
import { base64ToBytes, bytesToBase64, bytesToUtf8, joinFields, utf8ToBytes } from './encoding';
import { openKeyHybrid, sealKeyHybrid } from './keyWrap';
import { padPlaintext, unpadPlaintext } from './padding';
import { signHybrid } from './signing';
import type { HybridPrivateKeys, HybridPublicKeys, SigningPrivateKeys } from './types';

export interface InventoryContext {
  campaignId: string;
  /** A character id, or `party:<id>` for a party storage (see inventoryHolder) */
  holder: string;
}

/** Who a key is wrapped for: the DM keypair, a character's owner or one member of a party */
export type InventoryRecipient = 'dm' | 'owner' | { member: string };

/** The holder string of the context */
export const inventoryHolder = (holder: { characterId: string } | { partyId: string }): string =>
  'partyId' in holder ? `party:${holder.partyId}` : holder.characterId;

export interface SealedInventoryChange {
  iv: string;
  ciphertext: string;
  signature: string;
}

export class InventoryCryptoError extends Error {}

const recipientLabel = (recipient: InventoryRecipient) => (typeof recipient === 'string' ? recipient : `member:${recipient.member}`);

const keyAad = (ctx: InventoryContext, recipient: InventoryRecipient, dmKeyVersion: number) =>
  utf8ToBytes(`campaign-realms/inventory-key/v1|${ctx.campaignId}|${ctx.holder}|${recipientLabel(recipient)}|${dmKeyVersion}`);

const dataAad = (ctx: InventoryContext) => utf8ToBytes(`campaign-realms/inventory/v1|${ctx.campaignId}|${ctx.holder}`);

export function wrapInventoryKeyFor(
  key: Uint8Array,
  ctx: InventoryContext,
  recipient: InventoryRecipient,
  dmKeyVersion: number,
  publicKeys: HybridPublicKeys,
): Promise<string> {
  return sealKeyHybrid(key, keyAad(ctx, recipient, dmKeyVersion), publicKeys);
}

export function unwrapInventoryKey(
  wrapped: string,
  ctx: InventoryContext,
  recipient: InventoryRecipient,
  dmKeyVersion: number,
  privateKeys: HybridPrivateKeys,
): Promise<Uint8Array> {
  return openKeyHybrid(wrapped, keyAad(ctx, recipient, dmKeyVersion), privateKeys);
}

/** What the author signs: the context and the sealed bytes */
export const inventoryMessage = (ctx: InventoryContext, sealed: Pick<SealedInventoryChange, 'iv' | 'ciphertext'>): Uint8Array => joinFields([dataAad(ctx), base64ToBytes(sealed.iv), base64ToBytes(sealed.ciphertext)]);

export async function sealInventoryChange(key: Uint8Array, ctx: InventoryContext, value: unknown, signer: SigningPrivateKeys): Promise<SealedInventoryChange> {
  const aad = dataAad(ctx);
  const { iv, ciphertext } = await encryptAesGcm(key, padPlaintext(utf8ToBytes(JSON.stringify(value))), aad);
  const signature = signHybrid('inventory-change', inventoryMessage(ctx, { iv, ciphertext }), signer);
  return { iv, ciphertext, signature: bytesToBase64(signature) };
}

/** Verifies the author's signature, then decrypts; returns untrusted JSON */
export async function openInventoryChange(
  key: Uint8Array,
  ctx: InventoryContext,
  sealed: SealedInventoryChange,
  author: Signer,
): Promise<unknown> {
  const aad = dataAad(ctx);
  if (!(await isSignedBy({ domain: 'inventory-change', message: inventoryMessage(ctx, sealed), signature: sealed.signature }, author))) throw new InventoryCryptoError('signature-invalid');
  try {
    const padded = await decryptAesGcm(key, { iv: sealed.iv, ciphertext: sealed.ciphertext }, aad);
    return JSON.parse(bytesToUtf8(unpadPlaintext(padded)));
  } catch {
    throw new InventoryCryptoError('decrypt-failed');
  }
}
