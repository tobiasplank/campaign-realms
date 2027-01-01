import { describe, expect, it } from 'vitest';
import { decryptAesGcm, encryptAesGcm, generateRawAesKey } from '../aes';
import {
  hashSheetPlaintext,
  openApprovalSnapshot,
  sealApprovalSnapshot,
  openSection,
  parseSectionEnvelope,
  sealSection,
  SectionError,
  signApproval,
  verifyApproval,
  type SectionContext,
  type SectionEnvelope,
} from '../characterSections';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '../encoding';
import { CIPHERTEXT_TIERS, GCM_TAG_BYTES, MAX_PADDED_CONTENT_BYTES, padPlaintext, PaddingError, unpadPlaintext } from '../padding';
import { checkRevision, memoryRevisionStore } from '../revisionGuard';
import {
  generateSigningKeypair,
  HYBRID_SIGNATURE_BYTES,
  serializeSigningPrivateKeys,
  serializeSigningPublicKeys,
  signHybrid,
  signingPublicKeysFromPrivate,
  verifyHybrid,
} from '../signing';
import { ensureSigningKeys } from '../vault';

const owner = generateSigningKeypair();
const ownerPrivate = serializeSigningPrivateKeys(owner);
const ownerPublic = serializeSigningPublicKeys(owner);
const attacker = generateSigningKeypair();
const attackerPrivate = serializeSigningPrivateKeys(attacker);

const CHARACTER = '0190f5f4-1c2b-7cde-8f00-0123456789ab';
const OTHER_CHARACTER = '0190f5f4-1c2b-7cde-8f00-0123456789ac';
const CAMPAIGN = '0190f5f4-1c2b-7cde-8f00-00000000c001';
const ctx = (patch: Partial<SectionContext> = {}): SectionContext => ({
  characterId: CHARACTER,
  section: 'sheet',
  keyVersion: 1,
  revision: 1,
  ...patch,
});

/** Flips one bit of a base64 field */
function flip(base64: string, index = 0): string {
  const bytes = base64ToBytes(base64);
  bytes[index] ^= 0x01;
  return bytesToBase64(bytes);
}

async function expectSectionError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(SectionError);
  await expect(promise).rejects.toMatchObject({ code });
}

describe('AES-GCM with additional authenticated data', () => {
  it('decrypts only with the same context', async () => {
    const key = generateRawAesKey();
    const aad = utf8ToBytes('row-a');
    const payload = await encryptAesGcm(key, 'secret', aad);
    expect(new TextDecoder().decode(await decryptAesGcm(key, payload, aad))).toBe('secret');
    await expect(decryptAesGcm(key, payload, utf8ToBytes('row-b'))).rejects.toThrow();
    await expect(decryptAesGcm(key, payload)).rejects.toThrow();
  });

  it('keeps working without a context', async () => {
    const key = generateRawAesKey();
    const payload = await encryptAesGcm(key, 'legacy');
    expect(new TextDecoder().decode(await decryptAesGcm(key, payload))).toBe('legacy');
  });
});

describe('padding', () => {
  it('pads to the ciphertext tiers', () => {
    expect(padPlaintext(new Uint8Array(0)).length).toBe(1024 - GCM_TAG_BYTES);
    expect(padPlaintext(new Uint8Array(1004)).length).toBe(1024 - GCM_TAG_BYTES);
    expect(padPlaintext(new Uint8Array(1005)).length).toBe(4096 - GCM_TAG_BYTES);
    expect(padPlaintext(new Uint8Array(MAX_PADDED_CONTENT_BYTES)).length).toBe(256 * 1024 - GCM_TAG_BYTES);
    expect(() => padPlaintext(new Uint8Array(MAX_PADDED_CONTENT_BYTES + 1))).toThrow(PaddingError);
  });

  it('round-trips and rejects malformed padding', () => {
    const content = utf8ToBytes('Aldric of the Ninth Watch');
    const padded = padPlaintext(content);
    expect(unpadPlaintext(padded)).toEqual(content);
    const dirty = padded.slice();
    dirty[dirty.length - 1] = 1;
    expect(() => unpadPlaintext(dirty)).toThrow(PaddingError);
    const lying = padded.slice();
    new DataView(lying.buffer).setUint32(0, 5000);
    expect(() => unpadPlaintext(lying)).toThrow(PaddingError);
    expect(() => unpadPlaintext(new Uint8Array(100))).toThrow(PaddingError);
  });
});

describe('hybrid signatures', () => {
  const message = utf8ToBytes('message');

  it('verifies a valid signature', () => {
    const signature = signHybrid('character-section', message, ownerPrivate);
    expect(signature.length).toBe(HYBRID_SIGNATURE_BYTES);
    expect(verifyHybrid('character-section', message, signature, ownerPublic)).toBe(true);
    expect(signingPublicKeysFromPrivate(ownerPrivate)).toEqual(ownerPublic);
  });

  it('rejects a changed message, domain, key or signature', () => {
    const signature = signHybrid('character-section', message, ownerPrivate);
    expect(verifyHybrid('character-section', utf8ToBytes('messagf'), signature, ownerPublic)).toBe(false);
    expect(verifyHybrid('character-approval', message, signature, ownerPublic)).toBe(false);
    expect(verifyHybrid('character-section', message, signature, serializeSigningPublicKeys(attacker))).toBe(false);
    expect(verifyHybrid('character-section', message, signature.subarray(0, 100), ownerPublic)).toBe(false);
    const version = signature.slice();
    version[0] = 2;
    expect(verifyHybrid('character-section', message, version, ownerPublic)).toBe(false);
    expect(verifyHybrid('character-section', message, signature, { ...ownerPublic, mldsaPublicKey: 'AAAA' })).toBe(false);
  });

  it('needs both signatures: a valid Ed25519 part alone is not enough', () => {
    const signature = signHybrid('character-section', message, ownerPrivate);
    const brokenPq = signature.slice();
    brokenPq[HYBRID_SIGNATURE_BYTES - 1] ^= 0x01;
    expect(verifyHybrid('character-section', message, brokenPq, ownerPublic)).toBe(false);
    const brokenEd = signature.slice();
    brokenEd[1] ^= 0x01;
    expect(verifyHybrid('character-section', message, brokenEd, ownerPublic)).toBe(false);
    // Owner's Ed25519 part combined with an attacker's ML-DSA part
    const mixed = signature.slice();
    mixed.set(signHybrid('character-section', message, attackerPrivate).subarray(65), 65);
    expect(verifyHybrid('character-section', message, mixed, ownerPublic)).toBe(false);
  });

  it('adds signing keys to old vault contents once', () => {
    const old = { x25519PrivateKey: 'x', mlkemSecretKey: 'y' };
    const upgraded = ensureSigningKeys(old);
    expect(upgraded).not.toBeNull();
    expect(upgraded!.privateKeys).toMatchObject(old);
    expect(signingPublicKeysFromPrivate({
      ed25519PrivateKey: upgraded!.privateKeys.ed25519PrivateKey!,
      mldsaSecretKey: upgraded!.privateKeys.mldsaSecretKey!,
    })).toEqual(upgraded!.signingPublicKeys);
    expect(ensureSigningKeys(upgraded!.privateKeys)).toBeNull();
  });
});

describe('character sections', () => {
  const sheet = { version: 1, notes: 'Owes the guild 10 gp.' };

  it('seals and opens a section', async () => {
    const key = generateRawAesKey();
    const envelope = await sealSection(key, ctx(), sheet, ownerPrivate);
    expect(parseSectionEnvelope(envelope)).toEqual(envelope);
    expect(base64ToBytes(envelope.ct).length).toBe(CIPHERTEXT_TIERS[0]);
    const opened = await openSection(key, ctx(), envelope, ownerPublic);
    expect(opened.value).toEqual(sheet);
    expect(new TextDecoder().decode(opened.plaintext)).toBe(JSON.stringify(sheet));
  });

  it('hides the content length within a tier', async () => {
    const key = generateRawAesKey();
    const short = await sealSection(key, ctx(), { story: 'a' }, ownerPrivate);
    const long = await sealSection(key, ctx(), { story: 'a'.repeat(900) }, ownerPrivate);
    expect(base64ToBytes(short.ct).length).toBe(base64ToBytes(long.ct).length);
  });

  describe('swapping', () => {
    it('rejects a section moved to another character', async () => {
      const key = generateRawAesKey();
      const envelope = await sealSection(key, ctx(), sheet, ownerPrivate);
      await expectSectionError(openSection(key, ctx({ characterId: OTHER_CHARACTER }), envelope, ownerPublic), 'signature-invalid');
    });

    it('rejects a section moved to another section of the same character', async () => {
      const key = generateRawAesKey();
      const envelope = await sealSection(key, ctx({ section: 'story' }), sheet, ownerPrivate);
      await expectSectionError(openSection(key, ctx({ section: 'sheet' }), envelope, ownerPublic), 'signature-invalid');
    });

    it('rejects an envelope whose counters were rewritten', async () => {
      const key = generateRawAesKey();
      const envelope = await sealSection(key, ctx({ revision: 3 }), sheet, ownerPrivate);
      await expectSectionError(openSection(key, ctx({ revision: 4 }), envelope, ownerPublic), 'context-mismatch');
      await expectSectionError(openSection(key, ctx({ revision: 4 }), { ...envelope, revision: 4 }, ownerPublic), 'signature-invalid');
    });
  });

  describe('manipulation', () => {
    it('rejects changed ciphertext, IV or signature', async () => {
      const key = generateRawAesKey();
      const envelope = await sealSection(key, ctx(), sheet, ownerPrivate);
      await expectSectionError(openSection(key, ctx(), { ...envelope, ct: flip(envelope.ct, 40) }, ownerPublic), 'signature-invalid');
      await expectSectionError(openSection(key, ctx(), { ...envelope, iv: flip(envelope.iv) }, ownerPublic), 'signature-invalid');
      await expectSectionError(openSection(key, ctx(), { ...envelope, sig: flip(envelope.sig, 10) }, ownerPublic), 'signature-invalid');
    });

    it('rejects content forged by someone holding the section key', async () => {
      // A campaign member can decrypt (they hold the key) but can't sign as the owner.
      const key = generateRawAesKey();
      const forged = await sealSection(key, ctx(), { ...sheet, notes: 'forged' }, attackerPrivate);
      await expectSectionError(openSection(key, ctx(), forged, ownerPublic), 'signature-invalid');
    });

    it('fails to decrypt with another key', async () => {
      const envelope = await sealSection(generateRawAesKey(), ctx(), sheet, ownerPrivate);
      await expectSectionError(openSection(generateRawAesKey(), ctx(), envelope, ownerPublic), 'decrypt-failed');
    });
  });

  describe('rollback', () => {
    it('detects an older revision served after a newer one', async () => {
      const key = generateRawAesKey();
      const store = memoryRevisionStore();
      const old = await sealSection(key, ctx({ revision: 1 }), { notes: 'old' }, ownerPrivate);
      const current = await sealSection(key, ctx({ revision: 2 }), { notes: 'new' }, ownerPrivate);

      await openSection(key, ctx({ revision: 2 }), current, ownerPublic);
      expect(checkRevision(store, CHARACTER, 'sheet', 2)).toBe('new');
      expect(checkRevision(store, CHARACTER, 'sheet', 2)).toBe('current');

      // The old envelope is genuine and still opens, but the guard flags it.
      await openSection(key, ctx({ revision: 1 }), old, ownerPublic);
      expect(checkRevision(store, CHARACTER, 'sheet', 1)).toBe('rollback');
      expect(checkRevision(store, CHARACTER, 'sheet', 3)).toBe('new');
      expect(checkRevision(store, CHARACTER, 'story', 1)).toBe('new');
    });
  });

  it('rejects invalid contexts', async () => {
    const key = generateRawAesKey();
    await expectSectionError(sealSection(key, ctx({ characterId: 'not-a-uuid' }), sheet, ownerPrivate), 'context-invalid');
    await expectSectionError(sealSection(key, ctx({ revision: 0 }), sheet, ownerPrivate), 'context-invalid');
    await expectSectionError(sealSection(key, { ...ctx(), section: 'portrait' as never }, sheet, ownerPrivate), 'context-invalid');
  });
});

describe('parseSectionEnvelope', () => {
  let valid: SectionEnvelope;
  it('accepts a sealed envelope', async () => {
    valid = await sealSection(generateRawAesKey(), ctx(), { a: 1 }, ownerPrivate);
    expect(parseSectionEnvelope(JSON.parse(JSON.stringify(valid)))).toEqual(valid);
  });

  it.each([
    ['extra field', (e: SectionEnvelope) => ({ ...e, owner: 'x' })],
    ['missing field', ({ sig: _sig, ...e }: SectionEnvelope) => e],
    ['version 2', (e: SectionEnvelope) => ({ ...e, v: 2 })],
    ['revision 0', (e: SectionEnvelope) => ({ ...e, revision: 0 })],
    ['revision as string', (e: SectionEnvelope) => ({ ...e, revision: '1' })],
    ['short IV', (e: SectionEnvelope) => ({ ...e, iv: bytesToBase64(new Uint8Array(8)) })],
    ['ciphertext off tier', (e: SectionEnvelope) => ({ ...e, ct: bytesToBase64(new Uint8Array(1000)) })],
    ['ciphertext above 256 KiB', (e: SectionEnvelope) => ({ ...e, ct: bytesToBase64(new Uint8Array(1024 * 1024)) })],
    ['short signature', (e: SectionEnvelope) => ({ ...e, sig: bytesToBase64(new Uint8Array(64)) })],
    ['non-base64 signature', (e: SectionEnvelope) => ({ ...e, sig: '!'.repeat(e.sig.length) })],
    ['array', () => []],
    ['null', () => null],
  ])('rejects %s', (_, mutate) => {
    expect(parseSectionEnvelope(mutate(valid))).toBeNull();
  });
});

describe('DM approvals', () => {
  const dm = generateSigningKeypair();
  const dmPrivate = serializeSigningPrivateKeys(dm);
  const dmPublic = serializeSigningPublicKeys(dm);

  it('binds the approval to character, campaign, revision, ruleset and sheet', async () => {
    const sheetHash = await hashSheetPlaintext(utf8ToBytes('{"build":1}'));
    const statement = { characterId: CHARACTER, campaignId: CAMPAIGN, revision: 4, ruleset: 'srd-5.2.1', sheetHash };
    const signature = signApproval(statement, dmPrivate);
    expect(await verifyApproval(statement, bytesToBase64(signature), dmPublic)).toBe(true);

    const otherHash = await hashSheetPlaintext(utf8ToBytes('{"build":2}'));
    expect(await verifyApproval({ ...statement, sheetHash: otherHash }, bytesToBase64(signature), dmPublic)).toBe(false);
    expect(await verifyApproval({ ...statement, revision: 5 }, bytesToBase64(signature), dmPublic)).toBe(false);
    expect(await verifyApproval({ ...statement, characterId: OTHER_CHARACTER }, bytesToBase64(signature), dmPublic)).toBe(false);
    expect(await verifyApproval({ ...statement, campaignId: OTHER_CHARACTER }, bytesToBase64(signature), dmPublic)).toBe(false);
    expect(await verifyApproval({ ...statement, ruleset: 'srd-5.1' }, bytesToBase64(signature), dmPublic)).toBe(false);
    expect(await verifyApproval(statement, bytesToBase64(signature), ownerPublic)).toBe(false);
    expect(await verifyApproval({ ...statement, sheetHash: new Uint8Array(5) }, bytesToBase64(signature), dmPublic)).toBe(false);
  });

  it('a section signature is never a valid approval', async () => {
    const sheetHash = await hashSheetPlaintext(utf8ToBytes('x'));
    const statement = { characterId: CHARACTER, campaignId: CAMPAIGN, revision: 1, ruleset: 'srd-5.2.1', sheetHash };
    const signature = signApproval(statement, dmPrivate);
    expect(verifyHybrid('character-section', utf8ToBytes('anything'), signature, dmPublic)).toBe(false);
  });

  it('round-trips the approval snapshot and binds it to its context', async () => {
    const key = crypto.getRandomValues(new Uint8Array(32));
    const ctx = { characterId: CHARACTER, campaignId: CAMPAIGN, keyVersion: 2, revision: 7 };
    const plaintext = utf8ToBytes('{"version":1,"build":{},"notes":""}');
    const sealed = await sealApprovalSnapshot(key, ctx, plaintext);
    expect(base64ToBytes(sealed.ct).length).toBe(1024);
    expect(await openApprovalSnapshot(key, ctx, sealed)).toEqual(plaintext);
    await expect(openApprovalSnapshot(key, { ...ctx, revision: 8 }, sealed)).rejects.toBeInstanceOf(SectionError);
    await expect(openApprovalSnapshot(key, { ...ctx, campaignId: OTHER_CHARACTER }, sealed)).rejects.toBeInstanceOf(SectionError);
  });
});
