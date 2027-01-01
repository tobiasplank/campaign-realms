/**
 * Handing characters over and parking them in reserve (plan
 * 20261214_plan_character_handover.md).
 *
 * A DM role owns the character before the handover. Their browser opens
 * every section and wraps its key for the new owner, and wraps the key of
 * every inventory entry of the character for them; the server moves wrapped
 * keys and ownership in one step, so the character belongs to the player at
 * once. The sections still carry the former owner's signature: the new
 * owner's browser checks it against the former owner's signing keys (or,
 * when that account is gone, what the server and a DM say about it), then
 * re-encrypts every section with new keys, signs it and renews the campaign
 * grants (`finishHandover`). Until then nobody edits the character.
 */
import { generateRawAesKey } from '../crypto/aes';
import { sealSection, CHARACTER_SECTIONS, type CharacterSectionName } from '../crypto/characterSections';
import { checkRevision, localStorageRevisionStore } from '../crypto/revisionGuard';
import { mayUse, type FormerMark } from '../crypto/formerMembers';
import { wrapKeyForOwner } from '../crypto/keyWrap';
import type { Identity } from '../crypto/identity';
import type { HybridPublicKeys } from '../crypto/types';
import type { CampaignKeys } from '../campaign/keys';
import { reducePlayState } from '../play/detach';
import type { CharacterPlayState } from '../play/state';
import { parseCharacterCard, type CharacterCardSection, type CharacterSheetSection } from '../rules/srd521/parse';
import { shareCharacterEntriesWith } from '../campaign/inventoryStore';
import { CharacterApiError, copyPortraitOrRetry, keptWire, openOwnSection, ownerContext, reduceSheet, request, setCharacterStatus, wrapForCampaign } from './client';
import { REQUIRED_SHARES, type CharacterRecord, type CharacterShare } from './wire';

const revisionStore = localStorageRevisionStore();

/**
 * Hands an own character of a campaign to another member. `record` must
 * carry every stored section; `campaign` are the keys of the character's
 * campaign (DM roles open its inventory entries with the DM key).
 */
export async function handOverCharacter(
  record: CharacterRecord,
  identity: Identity,
  campaign: CampaignKeys,
  to: { userId: string; publicKeys: HybridPublicKeys },
): Promise<void> {
  if (!record.campaignId || record.campaignId !== campaign.campaignId) throw new CharacterApiError(409, 'not assigned');
  const present = CHARACTER_SECTIONS.filter((section) => record.sections[section]);
  const grants: { section: CharacterSectionName; wrappedKey: string }[] = [];
  for (const section of present) {
    const opened = await openOwnSection(record.id, section, record.sections[section], identity, false);
    if (!opened.ok) throw new CharacterApiError(422, 'damaged');
    grants.push({
      section,
      wrappedKey: await wrapKeyForOwner(opened.handle.key, ownerContext(record.id, section, opened.handle.keyVersion, { userId: to.userId }), to.publicKeys),
    });
  }
  const inventory = await shareCharacterEntriesWith(campaign.campaignId, record.id, campaign, to.publicKeys);
  await request(`/api/characters/${record.id}/handover`, { method: 'POST', body: JSON.stringify({ to: to.userId, grants, inventory }) });
}

/** Who gave the character away has no account any more, and no DM confirmed its sheet yet */
export class UnconfirmedHandoverError extends Error {
  constructor(
    /** What a DM has to confirm; empty unless the new owner is one and can do it themselves */
    readonly toConfirm: readonly { id: string; campaignId: string; former: FormerMark }[],
  ) {
    super('unconfirmed');
  }
}

/**
 * The new owner re-encrypts a handed-over character: every section is
 * checked against the former owner's signature, sealed with a new key
 * (key version + 1) and signed; the campaign grants the character had are
 * renewed for the new keys. False when the server had no room for a
 * checkpoint of the state taken over. Without `campaign` the character left
 * its campaign meanwhile, or that ended: then it is taken over outside of
 * one, as when its owner takes it out.
 */
export async function finishHandover(record: CharacterRecord, identity: Identity, campaign: CampaignKeys | null): Promise<boolean> {
  if (!record.handoverFrom || record.campaignId !== (campaign?.campaignId ?? null)) throw new CharacterApiError(409, 'no handover');
  const signer = record.handoverFrom.signingKeys;
  const nextVersion = record.keyVersion + 1;
  const present = CHARACTER_SECTIONS.filter((section) => record.sections[section]);
  // Card and sheet always go to the campaign; the other shares as the former owner set them
  const required = (share: CharacterShare) => REQUIRED_SHARES.some((entry) => entry.section === share.section && entry.recipientKind === share.recipientKind);
  const shares: CharacterShare[] = !campaign ? [] : [...REQUIRED_SHARES, ...record.shares.filter((share) => !required(share))].filter((share) => present.includes(share.section));
  const sections = [];
  const grants: { section: CharacterSectionName; recipientKind: string; campaignKeyVersion?: number; wrappedKey: string }[] = [];
  let hasFormer = false;
  const waiting: { id: string; campaignId: string; former: FormerMark }[] = [];
  for (const section of present) {
    const opened = await openOwnSection(record.id, section, record.sections[section], identity, false, signer);
    if (!opened.ok) throw new CharacterApiError(422, 'damaged');
    // The new signature would stand for it. What a DM role can read, a DM role confirms first;
    // the rest only its new owner reads
    if (campaign && opened.former && !mayUse(opened) && shares.some((share) => share.section === section)) waiting.push({ id: record.id, campaignId: campaign.campaignId, former: opened.former });
    if (waiting.length > 0) continue;
    const key = generateRawAesKey();
    const revision = opened.handle.revision + 1;
    const card = section === 'card' ? parseCharacterCard(opened.value) : null;
    let value: unknown = card ? await withOwnPortrait(card) : opened.value;
    if (!campaign && section === 'sheet') {
      const reduced = reduceSheet(opened.value as CharacterSheetSection);
      value = reduced.sheet;
      hasFormer = reduced.hasFormer;
    }
    if (!campaign && section === 'state') value = reducePlayState(opened.value as CharacterPlayState);
    const envelope = await sealSection(key, { characterId: record.id, section, keyVersion: nextVersion, revision }, value, identity.signingKeys);
    sections.push({ section, envelope });
    grants.push({ section, recipientKind: 'owner', wrappedKey: await wrapKeyForOwner(key, ownerContext(record.id, section, nextVersion, identity), identity.publicKeys) });
    if (!campaign) continue;
    for (const share of shares.filter((entry) => entry.section === section)) {
      grants.push({ section, recipientKind: share.recipientKind, ...(await wrapForCampaign(key, record.id, section, nextVersion, share.recipientKind, campaign)) });
    }
  }
  if (waiting.length > 0) throw new UnconfirmedHandoverError(campaign?.dmKeypair ? waiting : []);
  if (!campaign) {
    const ownerGrants = grants.map(({ section, wrappedKey }) => ({ section, wrappedKey }));
    await request(`/api/characters/${record.id}/rekey`, { method: 'POST', body: JSON.stringify({ sections, ownerGrants }) });
    for (const { section, envelope } of sections) checkRevision(revisionStore, record.id, section, envelope.revision);
    if (hasFormer && record.status === 'complete') await setCharacterStatus(record.id, 'draft');
    return true;
  }
  const { kept } = await request(`/api/characters/${record.id}/handover-finish`, { method: 'POST', body: JSON.stringify({ sections, grants }) }, keptWire);
  for (const { section, envelope } of sections) checkRevision(revisionStore, record.id, section, envelope.revision);
  return kept !== false;
}

/**
 * The portrait object lies in the former owner's storage; the new owner keeps
 * a copy of their own (the server lets them read the old one until the
 * handover is finished). Where no copy is possible the card names none, never
 * a file the owner can't read; a copy that may work later stops the handover,
 * which the owner's browser finishes the next time.
 */
async function withOwnPortrait(card: CharacterCardSection): Promise<CharacterCardSection> {
  if (!card.portrait) return card;
  const copied = await copyPortraitOrRetry(card.portrait);
  return { ...card, portrait: copied ? { ...card.portrait, ...copied } : null };
}
