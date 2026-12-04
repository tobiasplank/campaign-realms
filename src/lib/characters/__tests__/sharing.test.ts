import { describe, expect, it } from 'vitest';
import { generateRawAesKey } from '../../crypto/aes';
import { bytesToBase64, utf8ToBytes } from '../../crypto/encoding';
import { hashSheetPlaintext, sealApprovalSnapshot, sealSection, signApproval } from '../../crypto/characterSections';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from '../../crypto/signing';
import { wrapKeyForDm } from '../../crypto/keyWrap';
import { deriveDmKeypair, generateCampaignKey } from '../../crypto/campaignKeys';
import type { CampaignKeys } from '../../campaign/keys';
import { fighterBuild } from '../../rules/srd521/__tests__/fixtures';
import { approvalDiff, approvalState, openGrantedSection, type ApprovalTarget } from '../sharing';
import type { ApprovalRecord, GrantedSection } from '../wire';

const CHARACTER = '0193a1b2-0000-7000-8000-00000000c001';
const CAMPAIGN = '0193a1b2-0000-7000-8000-000000000001';
const OWNER = '0193a1b2-0000-7000-8000-0000000000aa';
const DM = '0193a1b2-0000-7000-8000-0000000000bb';

const owner = generateSigningKeypair();
const dm = generateSigningKeypair();
const ownerKeys = serializeSigningPublicKeys(owner);
const dmPerson = { id: DM, name: 'DM', signingKeys: serializeSigningPublicKeys(dm) };

const sheetValue = (level: number) => ({ version: 1, build: { ...fighterBuild(), level }, notes: '' });

async function setup() {
  const dmKeypair = await deriveDmKeypair(generateCampaignKey(), CAMPAIGN, 1);
  const campaign = {
    campaignId: CAMPAIGN,
    keys: {},
    dmKeypair,
    state: { versions: { campaign: 1, dm: 1 } },
  } as unknown as CampaignKeys;
  const sheetKey = generateRawAesKey();
  const ctx = { characterId: CHARACTER, section: 'sheet' as const, keyVersion: 1, revision: 3 };
  const stored = async (value: unknown): Promise<GrantedSection> => ({
    envelope: await sealSection(sheetKey, ctx, value, serializeSigningPrivateKeys(owner)),
    grants: [
      {
        recipientKind: 'campaign_gm',
        campaignKeyVersion: 1,
        wrappedKey: await wrapKeyForDm(sheetKey, { ...ctx, recipientKind: 'campaign_gm', recipientId: CAMPAIGN }, dmKeypair.publicKeys),
      },
    ],
  });
  return { campaign, sheetKey, stored };
}

async function approve(sheetKey: Uint8Array, plaintext: Uint8Array, revision: number): Promise<ApprovalRecord> {
  const sheetHash = await hashSheetPlaintext(plaintext);
  const signature = signApproval({ characterId: CHARACTER, campaignId: CAMPAIGN, revision, ruleset: 'srd-5.2.1', sheetHash }, serializeSigningPrivateKeys(dm));
  return {
    id: 'a1',
    approver: dmPerson,
    revision,
    keyVersion: 1,
    sheetHash: bytesToBase64(sheetHash),
    signature: bytesToBase64(signature),
    snapshot: await sealApprovalSnapshot(sheetKey, { characterId: CHARACTER, campaignId: CAMPAIGN, keyVersion: 1, revision }, plaintext),
    approvedAt: '2026-12-03T12:00:00Z',
  };
}

const target = (approvals: ApprovalRecord[]): ApprovalTarget => ({ characterId: CHARACTER, campaignId: CAMPAIGN, ruleset: 'srd-5.2.1', ownerId: OWNER, approvals });

describe('campaign members open characters', () => {
  it('opens the sheet through the DM grant and verifies the owner signature', async () => {
    const { campaign, stored } = await setup();
    const opened = await openGrantedSection(CHARACTER, 'sheet', await stored(sheetValue(1)), ownerKeys, campaign);
    expect(opened.ok && opened.value.build.level).toBe(1);
    expect(opened.ok && opened.plaintext).toEqual(utf8ToBytes(JSON.stringify(sheetValue(1))));
  });

  it('reports locked without a usable key and damaged with a wrong owner key', async () => {
    const { campaign, stored } = await setup();
    const section = await stored(sheetValue(1));
    const noDm = { ...campaign, dmKeypair: null } as CampaignKeys;
    expect(await openGrantedSection(CHARACTER, 'sheet', section, ownerKeys, noDm)).toEqual({ ok: false, reason: 'locked' });
    expect(await openGrantedSection(CHARACTER, 'sheet', section, dmPerson.signingKeys, campaign)).toEqual({ ok: false, reason: 'damaged' });
  });
});

describe('approvals', () => {
  it('is pending without a valid approval and ignores forged ones', async () => {
    const plaintext = utf8ToBytes(JSON.stringify(sheetValue(1)));
    expect(await approvalState(target([]), plaintext)).toEqual({ kind: 'pending' });
    const forged = { ...(await approve(generateRawAesKey(), plaintext, 3)), approver: { ...dmPerson, signingKeys: ownerKeys } };
    expect((await approvalState(target([forged]), plaintext)).kind).toBe('pending');
  });

  it('is approved for the signed sheet and changed after an edit, with a diff', async () => {
    const { campaign, sheetKey, stored } = await setup();
    const approvedPlaintext = utf8ToBytes(JSON.stringify(sheetValue(1)));
    const approval = await approve(sheetKey, approvedPlaintext, 3);
    expect(await approvalState(target([approval]), approvedPlaintext)).toMatchObject({ kind: 'approved', selfApproved: false });

    const current = await openGrantedSection(CHARACTER, 'sheet', await stored(sheetValue(2)), ownerKeys, campaign);
    if (!current.ok) throw new Error('not opened');
    expect((await approvalState(target([approval]), current.plaintext)).kind).toBe('changed');
    expect(await approvalDiff(target([approval]), approval, current.handle, current.value)).toEqual([{ field: 'level', before: 1, after: 2 }]);
    // A snapshot of another key version can't be compared.
    expect(await approvalDiff(target([approval]), approval, { ...current.handle, keyVersion: 2 }, current.value)).toBeNull();
  });
});
