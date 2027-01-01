/**
 * One character with everything the assistant's tools need (plan
 * 20261222_plan_assistant_reading_and_book_content.md, steps 2 and 6): the
 * opened sections, the derived sheet with the campaign's content, the
 * inventory, XP and the state of approval and proposal. Reading
 * (`character_read`) and writing (`character_update`) share it, so the
 * assistant changes exactly what it showed.
 *
 * A character in a campaign is opened only through `Session.open`, so the
 * assistant consent of every member counts there too.
 */
import { loadTranslations, type Locale } from '../../src/i18n';
import { fetchCampaignCharacterLists, fetchOwnCharacters, openOwnSection } from '../../src/lib/characters/client';
import { approvalNeed, loadApprovalRules, STRICT_APPROVAL } from '../../src/lib/characters/approvalNeed';
import { approvalTarget, openGrantedSection, type ApprovalTarget } from '../../src/lib/characters/sharing';
import { fetchProposal } from '../../src/lib/characters/proposals';
import type { ProposalStatus } from '../../src/lib/characters/proposalWire';
import type { CampaignCharacterRecord, CharacterRecord } from '../../src/lib/characters/wire';
import { fetchCharacterRules, loadStanding, type StandingWait } from '../../src/lib/campaign/advancementStore';
import type { CampaignCharacterRules } from '../../src/lib/campaign/rules';
import type { CharacterStanding } from '../../src/lib/campaign/advancements';
import { applyInventoryChanges, type Holdings } from '../../src/lib/campaign/inventory';
import { loadCharacterSheets, type SheetGap } from '../../src/lib/encounters/initiative';
import { campaignPlaySheet, defaultConditionOf, type CarriedSource } from '../../src/lib/items/carried';
import { openedPlayState, playLimits, type CharacterPlayState } from '../../src/lib/play/state';
import type { CharacterCardSection, CharacterSheetSection, CharacterStorySection } from '../../src/lib/rules/srd521/parse';
import type { RulesContent } from '../../src/lib/rules/srd521/content';
import type { CharacterSheet } from '../../src/lib/rules/srd521/types';
import { createRulesLabels, type RulesLabels } from '../../src/components/character/labels';
import type { CampaignSummary, OpenCampaign, Session } from './session';
import type { SheetApproval, SheetView } from './sheetText';
import { srdContent, srdSources } from './rulesSource';

export interface LoadedCharacter {
  id: string;
  publicId: string;
  /** The member's own character, or null for one shared with them */
  own: CharacterRecord | null;
  ownerId: string;
  status: string;
  campaign: { summary: CampaignSummary; open: OpenCampaign } | null;
  card: CharacterCardSection | null;
  section: CharacterSheetSection;
  story: CharacterStorySection | null;
  /** The player keeps the story (with its details) from the DM roles, or has none */
  storyHidden: boolean;
  /** Fitted to the sheet, whatever maximum its damage was counted on */
  play: CharacterPlayState | null;
  /** Revision of the stored sheet (`playLimits`) */
  sheetRevision: number;
  /** Key of the play state, to send play requests to the owner; null when it isn't shared */
  playKey: { key: Uint8Array; keyVersion: number } | null;
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  /** Null outside a campaign or when the ledger could not be read */
  ledger: CarriedSource | null;
  holdings: Holdings | null;
  rules: CampaignCharacterRules | null;
  standing: CharacterStanding | null;
  /** Why the Experience Points and levels are not known */
  standingWaits?: StandingWait | null;
  approval: SheetApproval | null;
  proposal: ProposalStatus | null;
  missing: SheetGap[];
}

export const ownCharacter = async (id: string): Promise<CharacterRecord | null> => (await fetchOwnCharacters()).find((record) => record.id === id) ?? null;

/** The campaign of an own character, opened (consent checked), or null outside campaigns */
export async function campaignOfOwn(session: Session, record: CharacterRecord): Promise<LoadedCharacter['campaign']> {
  if (!record.campaignId) return null;
  const summary = (await session.campaigns()).find((campaign) => campaign.id === record.campaignId);
  if (!summary) throw new Error('The character belongs to a campaign the member is no longer part of.');
  return { summary, open: await session.open(summary.publicId) };
}

/** A part that only adds to the sheet: a failure costs the line, never the sheet */
async function extra<T>(what: string, load: Promise<T>): Promise<T | null> {
  try {
    return await load;
  } catch (err) {
    console.error(`[characters] Loading the ${what} failed:`, err instanceof Error ? err.name : 'unknown');
    return null;
  }
}

/** Derived sheet, inventory, XP and proposal of a character in a campaign */
async function campaignParts(campaign: NonNullable<LoadedCharacter['campaign']>, who: { id: string; ownerId: string; level: number }, records: { own: CharacterRecord[]; shared: CampaignCharacterRecord[] }) {
  const { open } = campaign;
  const campaignId = open.summary.id;
  const missing: SheetGap[] = [];
  const derived = (await loadCharacterSheets({ campaignId, keys: open.keys, identity: open.identity, sources: await srdSources(), ...records, onGap: (gap) => missing.push(gap) })).get(who.id);
  if (!derived) throw new Error('The sheet could not be derived with the campaign content.');
  const ledger = derived.ledger ?? null;
  const [rules, proposal] = await Promise.all([extra('campaign rules', fetchCharacterRules(campaignId)), extra('proposal', fetchProposal(campaignId, who.id))]);
  const standing = rules && rules.advancement !== 'free' ? await extra('experience points', loadStanding({ campaignId, characterId: who.id, ownerId: who.ownerId, level: who.level, rules }, open.keys, open.identity)) : null;
  return {
    sheet: derived.sheet,
    content: derived.content,
    ledger,
    holdings: ledger ? applyInventoryChanges(derived.sheet.equipment, ledger.changes, ledger.book, defaultConditionOf(ledger.conditions)) : null,
    rules,
    standing: standing?.standing ?? null,
    standingWaits: standing?.waits ?? null,
    proposal: proposal?.proposal?.status ?? null,
    missing,
  };
}

/** Judged as the app does; without the campaign's rules only a real approval counts */
async function approvalOf(open: OpenCampaign, target: ApprovalTarget, sheet: Parameters<typeof approvalNeed>[1], content: RulesContent): Promise<SheetApproval> {
  const rules = (await extra('approval rules', loadApprovalRules(open.summary.id, open.keys, open.identity))) ?? STRICT_APPROVAL;
  const { state, settled } = await approvalNeed(target, sheet, content, rules);
  return settled && state.kind !== 'approved' ? 'settled' : state.kind;
}

/** The play state as it counts on this sheet */
const fitted = (play: CharacterPlayState | null, sheet: CharacterSheet, content: RulesContent, revision: number) => play && openedPlayState(play, playLimits(sheet, content, revision));

const labelsFor = async (lang: Locale, content: RulesContent, section: CharacterSheetSection) => createRulesLabels(await loadTranslations(lang), lang, content, section.references);

export async function loadOwnCharacter(session: Session, record: CharacterRecord, lang: Locale): Promise<LoadedCharacter> {
  if (record.handoverFrom) throw new Error('This character was handed over and is not re-encrypted yet. Open it once in the app first.');
  const identity = session.own();
  const campaign = await campaignOfOwn(session, record);
  const [card, sheet, story, state] = await Promise.all([
    openOwnSection(record.id, 'card', record.sections.card, identity),
    openOwnSection(record.id, 'sheet', record.sections.sheet, identity),
    openOwnSection(record.id, 'story', record.sections.story, identity),
    openOwnSection(record.id, 'state', record.sections.state, identity),
  ]);
  if (!sheet.ok) throw new Error(sheet.reason === 'missing' ? 'This character has no sheet yet. Open it once in the character wizard.' : 'The sheet of this character could not be decrypted.');
  const play = state.ok ? state.value : null;
  const base = {
    id: record.id,
    publicId: record.publicId,
    own: record,
    ownerId: identity.userId,
    status: record.status,
    campaign,
    card: card.ok ? card.value : null,
    section: sheet.value,
    story: story.ok ? story.value : null,
    storyHidden: false,
    sheetRevision: sheet.handle.revision,
    playKey: state.ok ? { key: state.handle.key, keyVersion: state.handle.keyVersion } : null,
  };
  if (campaign) {
    const parts = await campaignParts(campaign, { id: record.id, ownerId: identity.userId, level: sheet.value.build.level }, { own: [record], shared: [] });
    const lists = await extra('approvals', fetchCampaignCharacterLists(campaign.open.summary.id));
    const target = { characterId: record.id, campaignId: campaign.open.summary.id, ruleset: record.ruleset, ownerId: identity.userId, approvals: lists?.ownApprovals[record.id] ?? [] };
    const approval = lists ? await approvalOf(campaign.open, target, sheet, parts.content) : null;
    return { ...base, ...parts, play: fitted(play, parts.sheet, parts.content, base.sheetRevision), approval, labels: await labelsFor(lang, parts.content, sheet.value) };
  }
  const content = await srdContent();
  const derived = campaignPlaySheet(sheet.value.build, content, { play: play ?? undefined, revision: base.sheetRevision });
  return {
    ...base,
    sheet: derived,
    play: fitted(play, derived, content, base.sheetRevision),
    content,
    labels: await labelsFor(lang, content, sheet.value),
    ledger: null,
    holdings: null,
    rules: null,
    standing: play?.xp !== undefined ? { xp: play.xp, level: null } : null,
    approval: null,
    proposal: null,
    missing: [],
  };
}

export async function loadSharedCharacter(open: OpenCampaign, id: string, lang: Locale): Promise<LoadedCharacter> {
  const record = (await fetchCampaignCharacterLists(open.summary.id)).others.find((entry) => entry.id === id);
  if (!record) throw new Error('No character with this id in the campaign. Use campaign_roster.');
  const part = <S extends 'card' | 'sheet' | 'story' | 'state'>(section: S) => openGrantedSection(record.id, section, record.sections[section], record.owner.signingKeys, open.keys);
  const [card, sheet, story, state] = await Promise.all([part('card'), part('sheet'), part('story'), part('state')]);
  if (!sheet.ok) {
    throw new Error(
      sheet.reason === 'damaged'
        ? 'The sheet of this character could not be decrypted.'
        : 'No right to read this sheet: it is not shared with the member. DM roles read the sheets of a campaign; players only sheets their owner shares with everyone.',
    );
  }
  const campaign = { summary: open.summary, open };
  const parts = await campaignParts(campaign, { id: record.id, ownerId: record.owner.id, level: sheet.value.build.level }, { own: [], shared: [record] });
  return {
    id: record.id,
    publicId: record.publicId,
    own: null,
    ownerId: record.owner.id,
    status: record.status,
    campaign,
    card: card.ok ? card.value : null,
    section: sheet.value,
    story: story.ok ? story.value : null,
    storyHidden: !story.ok && story.reason !== 'damaged',
    play: fitted(state.ok ? state.value : null, parts.sheet, parts.content, sheet.handle.revision),
    sheetRevision: sheet.handle.revision,
    playKey: state.ok ? { key: state.handle.key, keyVersion: state.handle.keyVersion } : null,
    ...parts,
    approval: await approvalOf(open, approvalTarget(record), sheet, parts.content),
    labels: await labelsFor(lang, parts.content, sheet.value),
  };
}

/** The view `sheetText` prints */
export const viewOf = (character: LoadedCharacter): SheetView => ({
  name: character.card?.name ?? '(name not readable)',
  classLabel: character.card?.classLabel ?? '',
  speciesLabel: character.card?.speciesLabel ?? '',
  build: character.section.build,
  sheet: character.sheet,
  content: character.content,
  labels: character.labels,
  play: character.play,
  sheetRevision: character.sheetRevision,
  holdings: character.holdings,
  standing: character.standing,
  standingWaits: character.standingWaits ?? null,
  approval: character.approval,
  proposal: character.proposal,
  missing: character.missing,
  own: character.own ? { status: character.status, notes: character.section.notes, campaign: character.campaign ? `${character.campaign.summary.title} (${character.campaign.summary.publicId})` : null } : null,
  story: character.story,
  storyHidden: character.storyHidden,
});
