/**
 * Handing characters over and parking them in reserve (plan
 * 20261214_plan_character_handover.md).
 *
 * A DM role owns the character before the handover. Their browser opens
 * every section and wraps its key for the new owner, and wraps the key of
 * every inventory entry of the character for them; the server moves wrapped
 * keys and ownership in one step, so the character belongs to the player at
 * once. The sections still carry the former owner's signature: the new
 * owner's browser checks it against the former owner's signing keys, then
 * re-encrypts every section with new keys, signs it and renews the campaign
 * grants (`finishHandover`). Until then nobody edits the character.
 */
import { generateRawAesKey } from '../crypto/aes';
import { sealSection, CHARACTER_SECTIONS, type CharacterSectionName } from '../crypto/characterSections';
import { checkRevision, localStorageRevisionStore } from '../crypto/revisionGuard';
import { wrapKeyForOwner } from '../crypto/keyWrap';
import type { Identity } from '../crypto/identity';
import type { HybridPublicKeys } from '../crypto/types';
import type { CampaignKeys } from '../campaign/keys';
import { parseCharacterCard, type CharacterCardSection } from '../rules/srd521/parse';
import { shareCharacterEntriesWith } from '../campaign/inventoryStore';
import { CharacterApiError, copyPortrait, openOwnSection, ownerContext, request, wrapForCampaign } from './client';
import { REQUIRED_SHARES, type CharacterRecord, type CharacterShare } from './wire';

const revisionStore = localStorageRevisionStore();

/** Parks an own character in reserve for a campaign (`null`: out of reserve; the character limit applies again) */
export async function setCharacterReserve(characterId: string, campaignId: string | null): Promise<void> {
  await request(`/api/characters/${characterId}/reserve`, { method: 'POST', body: JSON.stringify({ campaignId }) });
}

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

/**
 * The new owner re-encrypts a handed-over character: every section is
 * checked against the former owner's signature, sealed with a new key
 * (key version + 1) and signed; the campaign grants the character had are
 * renewed for the new keys.
 */
export async function finishHandover(record: CharacterRecord, identity: Identity, campaign: CampaignKeys): Promise<void> {
  const signer = record.handoverFrom?.signingKeys;
  if (!signer || !record.campaignId || record.campaignId !== campaign.campaignId) throw new CharacterApiError(409, 'no handover');
  const nextVersion = record.keyVersion + 1;
  const present = CHARACTER_SECTIONS.filter((section) => record.sections[section]);
  // Card and sheet always go to the campaign; the other shares as the former owner set them
  const required = (share: CharacterShare) => REQUIRED_SHARES.some((entry) => entry.section === share.section && entry.recipientKind === share.recipientKind);
  const shares: CharacterShare[] = [...REQUIRED_SHARES, ...record.shares.filter((share) => !required(share))].filter((share) => present.includes(share.section));
  const sections = [];
  const grants: { section: CharacterSectionName; recipientKind: string; campaignKeyVersion?: number; wrappedKey: string }[] = [];
  for (const section of present) {
    const opened = await openOwnSection(record.id, section, record.sections[section], identity, false, signer);
    if (!opened.ok) throw new CharacterApiError(422, 'damaged');
    const key = generateRawAesKey();
    const revision = opened.handle.revision + 1;
    const card = section === 'card' ? parseCharacterCard(opened.value) : null;
    const value = card ? await withOwnPortrait(card) : opened.value;
    const envelope = await sealSection(key, { characterId: record.id, section, keyVersion: nextVersion, revision }, value, identity.signingKeys);
    sections.push({ section, envelope });
    grants.push({ section, recipientKind: 'owner', wrappedKey: await wrapKeyForOwner(key, ownerContext(record.id, section, nextVersion, identity), identity.publicKeys) });
    for (const share of shares.filter((entry) => entry.section === section)) {
      grants.push({ section, recipientKind: share.recipientKind, ...(await wrapForCampaign(key, record.id, section, nextVersion, share.recipientKind, campaign)) });
    }
  }
  await request(`/api/characters/${record.id}/handover-finish`, { method: 'POST', body: JSON.stringify({ sections, grants }) });
  for (const { section, envelope } of sections) checkRevision(revisionStore, record.id, section, envelope.revision);
}

/**
 * The portrait object lies in the former owner's storage; the new owner keeps
 * a copy of their own (the server lets them read the old one until the
 * handover is finished). A failed copy keeps the old reference.
 */
async function withOwnPortrait(card: CharacterCardSection): Promise<CharacterCardSection> {
  if (!card.portrait) return card;
  const copied = await copyPortrait(card.portrait);
  if (!copied) return card;
  return { ...card, portrait: card.portrait.crop ? { ...copied, crop: card.portrait.crop } : copied };
}
