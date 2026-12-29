/**
 * Encryption of character proposals (plan section 7.11, phase 10c).
 *
 * One fresh AES key per proposal, wrapped for the campaign's DM keypair
 * (every DM role) and for the character owner. The DM part (takeover
 * progress and proposal) is signed by the DM who wrote it, the player part
 * (answers) by the owner. Data and signatures are bound to character,
 * campaign, part and the revision of the DM part, so the server can't move
 * a part to another character or replay answers to an older proposal.
 */
import { decryptAesGcm, encryptAesGcm } from './aes';
import { base64ToBytes, bytesToBase64, bytesToUtf8, utf8ToBytes } from './encoding';
import { joinFields } from './characterSections';
import { openKeyHybrid, sealKeyHybrid } from './keyWrap';
import { padPlaintext, unpadPlaintext } from './padding';
import { signHybrid, verifyHybrid } from './signing';
import type { HybridPrivateKeys, HybridPublicKeys, SigningPrivateKeys, SigningPublicKeys } from './types';

/** `edit`: what a DM role changed on the character itself (characters/edits.ts); its row counts revisions of its own */
export type ProposalPart = 'dm' | 'player' | 'edit';

export interface ProposalContext {
  characterId: string;
  campaignId: string;
}

export interface SealedProposalPart {
  iv: string;
  ciphertext: string;
  signature: string;
}

export class ProposalCryptoError extends Error {}

const keyAad = (ctx: ProposalContext, recipient: 'dm' | 'owner', dmKeyVersion: number) =>
  utf8ToBytes(`campaign-realms/proposal-key/v1|${ctx.characterId}|${ctx.campaignId}|${recipient}|${dmKeyVersion}`);

const partAad = (ctx: ProposalContext, part: ProposalPart, revision: number) =>
  utf8ToBytes(`campaign-realms/proposal/v1|${ctx.characterId}|${ctx.campaignId}|${part}|${revision}`);

/** Wraps a proposal key for the DM keypair and the owner */
export async function wrapProposalKey(
  key: Uint8Array,
  ctx: ProposalContext,
  dmKeyVersion: number,
  dmPublicKeys: HybridPublicKeys,
  ownerPublicKeys: HybridPublicKeys,
): Promise<{ dmWrappedKey: string; ownerWrappedKey: string }> {
  return {
    dmWrappedKey: await sealKeyHybrid(key, keyAad(ctx, 'dm', dmKeyVersion), dmPublicKeys),
    ownerWrappedKey: await sealKeyHybrid(key, keyAad(ctx, 'owner', dmKeyVersion), ownerPublicKeys),
  };
}

export async function unwrapProposalKey(
  wrapped: string,
  ctx: ProposalContext,
  recipient: 'dm' | 'owner',
  dmKeyVersion: number,
  privateKeys: HybridPrivateKeys,
): Promise<Uint8Array> {
  return openKeyHybrid(wrapped, keyAad(ctx, recipient, dmKeyVersion), privateKeys);
}

export async function sealProposalPart(
  key: Uint8Array,
  ctx: ProposalContext,
  part: ProposalPart,
  revision: number,
  value: unknown,
  signer: SigningPrivateKeys,
): Promise<SealedProposalPart> {
  const aad = partAad(ctx, part, revision);
  const { iv, ciphertext } = await encryptAesGcm(key, padPlaintext(utf8ToBytes(JSON.stringify(value))), aad);
  const signature = signHybrid('character-proposal', joinFields([aad, base64ToBytes(iv), base64ToBytes(ciphertext)]), signer);
  return { iv, ciphertext, signature: bytesToBase64(signature) };
}

/** Verifies the author's signature, then decrypts; returns untrusted JSON */
export async function openProposalPart(
  key: Uint8Array,
  ctx: ProposalContext,
  part: ProposalPart,
  revision: number,
  sealed: SealedProposalPart,
  author: SigningPublicKeys,
): Promise<unknown> {
  const aad = partAad(ctx, part, revision);
  const message = joinFields([aad, base64ToBytes(sealed.iv), base64ToBytes(sealed.ciphertext)]);
  if (!verifyHybrid('character-proposal', message, base64ToBytes(sealed.signature), author)) throw new ProposalCryptoError('signature-invalid');
  try {
    const padded = await decryptAesGcm(key, { iv: sealed.iv, ciphertext: sealed.ciphertext }, aad);
    return JSON.parse(bytesToUtf8(unpadPlaintext(padded)));
  } catch {
    throw new ProposalCryptoError('decrypt-failed');
  }
}
