/**
 * Characters inside a campaign (plan sections 6.3 and 6.5), in the browser:
 * opening sections through campaign grants, the owner's sharing toggles and
 * the DM approval with its status and diff.
 *
 * Nothing here trusts the server: sections are verified against the owner's
 * signing key, approvals against the approver's signing key and the sheet
 * hash, snapshots against the hash of their approval.
 */
import { markPart, sectionRow, signerOf } from '../crypto/formerMembers';
import { generateRawAesKey } from '../crypto/aes';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import {
  CHARACTER_SECTIONS,
  hashSheetPlaintext,
  openApprovalSnapshot,
  openSection,
  sealApprovalSnapshot,
  sealSection,
  signApproval,
  verifyApproval,
  type CharacterSectionName,
} from '../crypto/characterSections';
import { KeyWrapError, unwrapKeyForDm, unwrapKeyWithCampaignKey, wrapKeyForOwner, type KeyWrapContext } from '../crypto/keyWrap';
import type { Identity } from '../crypto/identity';
import type { SigningPublicKeys } from '../crypto/types';
import type { CampaignKeys } from '../campaign/keys';
import { diffSheets, type SheetChange } from '../rules/srd521/diff';
import { parseCharacterSheet, type CharacterSheetSection } from '../rules/srd521/parse';
import {
  CharacterApiError,
  keptWire,
  openOwnSection,
  ownerContext,
  parseSectionValue,
  recordRevision,
  request,
  wrapForCampaign,
  type OpenResult,
  type SectionHandle,
} from './client';
import {
  REQUIRED_SHARES,
  type ApprovalRecord,
  type CampaignCharacterRecord,
  type CharacterRecord,
  type CharacterShare,
  type GrantedSection,
} from './wire';

const sameShare = (a: CharacterShare, b: CharacterShare) => a.section === b.section && a.recipientKind === b.recipientKind;

// ---------------------------------------------------------------------------
// Opening sections as a campaign member
// ---------------------------------------------------------------------------

/** The section key through a grant this member can open, or null */
async function unwrapGranted(
  characterId: string,
  section: CharacterSectionName,
  stored: GrantedSection,
  campaign: CampaignKeys,
): Promise<Uint8Array | null> {
  // DM roles prefer the DM grant; both lead to the same section key.
  const ordered = [...stored.grants].sort((a, b) => (a.recipientKind === 'campaign_gm' ? -1 : 0) - (b.recipientKind === 'campaign_gm' ? -1 : 0));
  for (const grant of ordered) {
    const ctx: KeyWrapContext = {
      characterId,
      section,
      keyVersion: stored.envelope.keyVersion,
      recipientKind: grant.recipientKind,
      recipientId: campaign.campaignId,
    };
    try {
      if (grant.recipientKind === 'campaign_gm') {
        if (!campaign.dmKeypair || grant.campaignKeyVersion !== campaign.state.versions.dm) continue;
        return await unwrapKeyForDm(grant.wrappedKey, ctx, campaign.dmKeypair.privateKeys);
      }
      const campaignKey = campaign.keys.campaign;
      if (!campaignKey || grant.campaignKeyVersion !== campaignKey.version) continue;
      return await unwrapKeyWithCampaignKey(grant.wrappedKey, ctx, campaignKey.key);
    } catch (err) {
      if (!(err instanceof KeyWrapError)) throw err;
    }
  }
  return null;
}

/**
 * Opens someone's section through a campaign grant: owner signature first,
 * then decryption and the strict parser. 'locked' when no usable grant.
 */
export async function openGrantedSection<S extends CharacterSectionName>(
  characterId: string,
  section: S,
  stored: GrantedSection | undefined,
  ownerKeys: SigningPublicKeys | null,
  campaign: CampaignKeys,
): Promise<OpenResult<S, 'missing' | 'damaged' | 'locked'>> {
  if (!stored) return { ok: false, reason: 'missing' };
  const { envelope, origin } = stored;
  const signer = signerOf(envelope.sig, ownerKeys, origin, sectionRow(characterId, section, envelope));
  if (!signer) return { ok: false, reason: 'damaged' };
  const key = await unwrapGranted(characterId, section, stored, campaign);
  if (!key) return { ok: false, reason: 'locked' };
  try {
    const opened = await openSection(key, { characterId, section, keyVersion: envelope.keyVersion, revision: envelope.revision }, envelope, signer);
    const value = parseSectionValue(section, opened.value);
    if (!value) return { ok: false, reason: 'damaged' };
    const rollback = recordRevision(characterId, section, envelope.revision) === 'rollback';
    return {
      ok: true,
      value,
      handle: { key, keyVersion: envelope.keyVersion, revision: envelope.revision },
      rollback,
      raw: opened.value,
      plaintext: opened.plaintext,
      ...markPart(envelope.sig, origin),
    };
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}

// ---------------------------------------------------------------------------
// Sharing toggles (owner)
// ---------------------------------------------------------------------------

/** Grants a section to the campaign (sheet to all members, story to the DM roles) */
export async function shareSection(record: CharacterRecord, share: CharacterShare, campaign: CampaignKeys, identity: Identity): Promise<void> {
  const opened = await openOwnSection(record.id, share.section, record.sections[share.section], identity);
  if (!opened.ok) throw new CharacterApiError(422, 'damaged');
  const wrapped = await wrapForCampaign(opened.handle.key, record.id, share.section, opened.handle.keyVersion, share.recipientKind, campaign);
  await request(`/api/characters/${record.id}/shares`, {
    method: 'POST',
    body: JSON.stringify({ section: share.section, recipientKind: share.recipientKind, ...wrapped }),
  });
}

/**
 * Withdraws shares: every section gets a new key (key version + 1), and only
 * the required campaign grants plus `keep` are issued again. Members who
 * lose access can't read later revisions; the stored bytes of each section
 * stay the same plaintext, so approvals remain valid.
 */
export async function reshareCharacter(record: CharacterRecord, keep: CharacterShare[], campaign: CampaignKeys, identity: Identity): Promise<void> {
  const nextVersion = record.keyVersion + 1;
  const present = CHARACTER_SECTIONS.filter((section) => record.sections[section]);
  const sections = [];
  const grants = [];
  const shares = [...REQUIRED_SHARES, ...keep.filter((share) => !REQUIRED_SHARES.some((required) => sameShare(required, share)))];
  for (const section of present) {
    const opened = await openOwnSection(record.id, section, record.sections[section], identity);
    if (!opened.ok) throw new CharacterApiError(422, 'damaged');
    const key = generateRawAesKey();
    const revision = opened.handle.revision + 1;
    const envelope = await sealSection(key, { characterId: record.id, section, keyVersion: nextVersion, revision }, opened.raw, identity.signingKeys);
    sections.push({ section, envelope });
    grants.push({
      section,
      recipientKind: 'owner',
      wrappedKey: await wrapKeyForOwner(key, ownerContext(record.id, section, nextVersion, identity), identity.publicKeys),
    });
    for (const share of shares.filter((candidate) => candidate.section === section)) {
      grants.push({ section, recipientKind: share.recipientKind, ...(await wrapForCampaign(key, record.id, section, nextVersion, share.recipientKind, campaign)) });
    }
  }
  await request(`/api/characters/${record.id}/reshare`, { method: 'POST', body: JSON.stringify({ sections, grants }) });
  for (const { section, envelope } of sections) recordRevision(record.id, section, envelope.revision);
}

// ---------------------------------------------------------------------------
// Approvals (plan section 6.5)
// ---------------------------------------------------------------------------

export interface ApprovalTarget {
  characterId: string;
  campaignId: string;
  ruleset: string;
  ownerId: string;
  approvals: ApprovalRecord[];
  approvalsUnread?: true;
}

export type ApprovalState =
  /** The approvals could not be loaded; never an approval */
  | { kind: 'unread' }
  | { kind: 'pending' }
  | { kind: 'approved'; approval: ApprovalRecord; selfApproved: boolean }
  | { kind: 'changed'; approval: ApprovalRecord; selfApproved: boolean };

export const approvalTarget = (record: CampaignCharacterRecord): ApprovalTarget => ({
  characterId: record.id,
  campaignId: record.campaignId,
  ruleset: record.ruleset,
  ownerId: record.owner.id,
  approvals: record.approvals,
  ...(record.approvalsUnread ? { approvalsUnread: true as const } : {}),
});

const statementOf = (target: ApprovalTarget, approval: ApprovalRecord) => ({
  characterId: target.characterId,
  campaignId: target.campaignId,
  revision: approval.revision,
  ruleset: target.ruleset,
  sheetHash: base64ToBytes(approval.sheetHash),
});

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a[index] ^ b[index];
  return diff === 0;
}

/**
 * Status of the current sheet: the newest approval with a valid signature
 * counts. Approvals with invalid signatures are ignored (a server could
 * have invented them).
 */
export async function approvalState(target: ApprovalTarget, sheetPlaintext: Uint8Array): Promise<ApprovalState> {
  if (target.approvalsUnread) return { kind: 'unread' };
  let approval: ApprovalRecord | undefined;
  for (const candidate of target.approvals) {
    // An approval nobody confirmed in time is none: the character waits for one again
    if (candidate.signature === '' && candidate.origin?.state === 'unconfirmed') continue;
    const signer = signerOf(candidate.signature, candidate.approver.signingKeys, candidate.origin, { target: 'approval', id: candidate.id, section: null, revision: null, authorRole: null, distributionId: null });
    if (!signer || !(await verifyApproval(statementOf(target, candidate), candidate.signature, signer))) continue;
    approval = candidate;
    break;
  }
  if (!approval) return { kind: 'pending' };
  const selfApproved = approval.approver.id === target.ownerId;
  const current = await hashSheetPlaintext(sheetPlaintext);
  return equalBytes(current, base64ToBytes(approval.sheetHash))
    ? { kind: 'approved', approval, selfApproved }
    : { kind: 'changed', approval, selfApproved };
}

/**
 * The sheet an approval was given for, from its snapshot. Null when the
 * snapshot can't be opened (the character was re-encrypted since) or doesn't
 * match the approved hash.
 */
export async function approvedSheet(target: ApprovalTarget, approval: ApprovalRecord, sheet: SectionHandle): Promise<CharacterSheetSection | null> {
  if (approval.keyVersion !== sheet.keyVersion) return null;
  try {
    const plaintext = await openApprovalSnapshot(
      sheet.key,
      { characterId: target.characterId, campaignId: target.campaignId, keyVersion: approval.keyVersion, revision: approval.revision },
      approval.snapshot,
    );
    if (!equalBytes(await hashSheetPlaintext(plaintext), base64ToBytes(approval.sheetHash))) return null;
    return parseCharacterSheet(JSON.parse(new TextDecoder().decode(plaintext)));
  } catch {
    return null;
  }
}

/** What changed since an approval; null when its snapshot can't be read */
export async function approvalDiff(
  target: ApprovalTarget,
  approval: ApprovalRecord,
  sheet: SectionHandle,
  current: CharacterSheetSection,
): Promise<SheetChange[] | null> {
  const before = await approvedSheet(target, approval, sheet);
  return before ? diffSheets(before, current) : null;
}

/** Signs the opened sheet revision and stores the approval with its snapshot */
export async function approveCharacter(
  target: ApprovalTarget,
  sheet: { handle: SectionHandle; plaintext: Uint8Array },
  identity: Identity,
): Promise<boolean> {
  const sheetHash = await hashSheetPlaintext(sheet.plaintext);
  const revision = sheet.handle.revision;
  const signature = signApproval({ characterId: target.characterId, campaignId: target.campaignId, revision, ruleset: target.ruleset, sheetHash }, identity.signingKeys);
  const snapshot = await sealApprovalSnapshot(
    sheet.handle.key,
    { characterId: target.characterId, campaignId: target.campaignId, keyVersion: sheet.handle.keyVersion, revision },
    sheet.plaintext,
  );
  const { kept } = await request(`/api/characters/${target.characterId}/approve`, {
    method: 'POST',
    body: JSON.stringify({ revision, sheetHash: bytesToBase64(sheetHash), signature: bytesToBase64(signature), snapshot }),
  }, keptWire);
  return kept !== false;
}
