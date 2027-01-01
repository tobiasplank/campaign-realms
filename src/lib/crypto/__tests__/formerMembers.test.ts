import { beforeAll, describe, expect, it } from 'vitest';
import { bytesToBase64, utf8ToBytes } from '../encoding';
import { formerMark, hashMessage, isSignedBy, mayUse, signerOf, signOrigin, verifyOriginSignature, type FormerRowRef, type Origin, type SignedRow } from '../formerMembers';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys, signHybrid } from '../signing';

const person = () => {
  const pair = generateSigningKeypair();
  return { secret: serializeSigningPrivateKeys(pair), open: serializeSigningPublicKeys(pair) };
};
const [lea, max, eve] = [person(), person(), person()];
const CAMPAIGN = '01900000-0000-7000-8000-000000000001';
const row: FormerRowRef = { target: 'entry', campaignId: CAMPAIGN, id: '01900000-0000-7000-8000-000000000002', section: null, revision: null, authorRole: 'dm', distributionId: '01900000-0000-7000-8000-000000000003' };
const message = utf8ToBytes('campaign|holder|sealed bytes');
const written: SignedRow = { domain: 'inventory-change', message, signature: bytesToBase64(signHybrid('inventory-change', message, lea.secret)) };
/** As the row stands once the account and its keys are gone */
const left: SignedRow = { ...written, signature: '' };

let hash = '';
let confirmed: Origin;
beforeAll(async () => {
  hash = await hashMessage(message);
  confirmed = { state: 'confirmed', campaignId: CAMPAIGN, messageHash: hash, signature: signOrigin(row, 'confirmed', hash, max.secret), by: { id: 'max', name: 'Max', signingKeys: max.open } };
});
const { campaignId: _campaign, ...rest } = row;
const opens = async (signed: SignedRow, origin: Origin | null, author: typeof lea.open | null = null, ref: Omit<FormerRowRef, 'campaignId'> = rest) => {
  const signer = signerOf(signed.signature, author, origin, ref);
  return signer !== null && (await isSignedBy(signed, signer));
};

describe('rows of former members', () => {
  it('are checked against their author as long as the signature is there', async () => {
    expect(await opens(written, null, lea.open)).toBe(true);
    expect(await opens(written, null, eve.open)).toBe(false);
    // Whatever the server says about it: a signature nobody can check is wrong
    expect(await opens(written, confirmed, null)).toBe(false);
  });

  it('stay open with the confirmation of a DM', async () => {
    expect(await opens(left, confirmed)).toBe(true);
    expect(await opens(left, null)).toBe(false);
    expect(await opens(left, { ...confirmed, by: { id: 'eve', name: 'Eve', signingKeys: eve.open } })).toBe(false);
    expect(await opens(left, { ...confirmed, by: null })).toBe(false);
  });

  it('keep the confirmation bound to the row, its bytes and what the server tells about the author', async () => {
    expect(await opens({ ...left, message: utf8ToBytes('other bytes') }, confirmed)).toBe(false);
    for (const change of [{ id: CAMPAIGN }, { target: 'approval' as const }, { authorRole: 'owner' }, { distributionId: null }, { revision: 1 }, { section: 'card' }]) {
      expect(await opens(left, confirmed, null, { ...rest, ...change }), JSON.stringify(change)).toBe(false);
    }
    expect(await opens(left, { ...confirmed, campaignId: row.id })).toBe(false);
  });

  it('never let a vouched row pass for a confirmed one', async () => {
    expect(await opens(left, { ...confirmed, state: 'vouched' })).toBe(false);
    const vouched: Origin = { ...confirmed, state: 'vouched', signature: signOrigin(row, 'vouched', hash, max.secret) };
    expect(await opens(left, vouched)).toBe(true);
    expect(await opens(left, { ...vouched, state: 'confirmed' })).toBe(false);
  });

  it('are for reading only when nobody confirmed them, and closed when damaged', async () => {
    const open: Origin = { ...confirmed, state: 'unconfirmed', signature: null, by: null };
    expect(await opens(left, open)).toBe(true);
    // What a DM may vouch for is what the server had checked
    expect(await opens({ ...left, message: utf8ToBytes('other bytes') }, open)).toBe(false);
    expect(await opens(left, { ...open, messageHash: null })).toBe(false);
    expect(formerMark('', open)).toEqual({ state: 'unconfirmed', by: '', seen: hash });
    expect(mayUse({ former: formerMark('', open) ?? undefined })).toBe(false);
    expect(mayUse({ former: formerMark('', confirmed) ?? undefined })).toBe(true);
    expect(mayUse({})).toBe(true);
    expect(await opens(left, { ...open, state: 'damaged' })).toBe(false);
    expect(formerMark('', { ...open, state: 'damaged' })).toBeNull();
    expect(formerMark(written.signature, confirmed)).toBeNull();
  });

  it('refuse a confirmation that is no signature', () => {
    expect(verifyOriginSignature(row, 'confirmed', hash, 'AAAA', max.open)).toBe(false);
    expect(verifyOriginSignature(row, 'confirmed', hash, '%', max.open)).toBe(false);
  });
});
