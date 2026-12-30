/**
 * The proposal that waits on a character, for reading, joining and taking
 * back (documentation/20261228_plan_edit_for_player_and_approvals.md). A
 * character holds one proposal at a time, so a new change joins the one that
 * waits: only the points about the same decision are replaced, and the user
 * reads which ones before anything is written. Points of other DMs are never
 * dropped in silence.
 */
import type { TranslationDictionary } from '../../src/i18n/en';
import { changeTitle, describeChange, proposalSteps, stepBuilds } from '../../src/components/character/proposalText';
import type { RulesLabels } from '../../src/components/character/labels';
import { fetchProposal, openProposalAsDm, openProposalAsOwner } from '../../src/lib/characters/proposals';
import type { ProposalResponse } from '../../src/lib/characters/proposalWire';
import type { RulesContent } from '../../src/lib/rules/srd521/content';
import type { CharacterBuild } from '../../src/lib/rules/srd521/types';
import { PROPOSAL_LIMITS, PROPOSAL_VERSION, type BuildChange, type DmProposal, type ProposalItem } from '../../src/lib/rules/srd521/proposals';
import { isObject } from '../../src/lib/validate';
import type { OpenCampaign } from './session';

export interface WaitingProposal {
  status: 'sent' | 'draft';
  revision: number;
  /** Null when it was encrypted for a former DM key and can't be read any more */
  proposal: DmProposal | null;
}

export interface StoredProposals {
  response: ProposalResponse;
  /** Key of what is stored now, to go on with */
  key: Uint8Array | null;
  waiting: WaitingProposal | null;
}

export async function storedProposal(open: OpenCampaign, characterId: string, asOwner = false): Promise<StoredProposals> {
  const response = await fetchProposal(open.summary.id, characterId);
  const { proposal } = response;
  if (!proposal) return { response, key: null, waiting: null };
  const ctx = { characterId, campaignId: open.summary.id };
  const opened = await (asOwner ? openProposalAsOwner(response, ctx, open.identity) : openProposalAsDm(response, ctx, open.keys)).catch(() => null);
  return {
    response,
    key: opened?.key ?? null,
    waiting: proposal.status === 'answered' ? null : { status: proposal.status, revision: proposal.revision, proposal: opened?.proposal ?? null },
  };
}

/** The decision a change is about; null for points that stand on their own */
function decisionOf(change: BuildChange): string | null {
  switch (change.kind) {
    case 'field':
    case 'story':
      return `${change.kind}:${change.field}`;
    case 'pick':
    case 'remove':
    case 'choice':
      return `choice:${change.slotId}`;
    case 'note':
    case 'companion':
      return null;
    default:
      return change.kind;
  }
}

const without = <T extends object>(values: T, named: object): T => Object.fromEntries(Object.entries(values).filter(([key]) => !(key in named))) as T;

/** What is left of a waiting change beside a new one; null when nothing is */
function besides(waiting: BuildChange, next: BuildChange): BuildChange | null {
  if (decisionOf(waiting) === null || decisionOf(waiting) !== decisionOf(next)) return waiting;
  // These hold several values: only the ones named anew go
  if (waiting.kind === 'profile' && next.kind === 'profile') {
    const profile = without(waiting.profile, next.profile);
    return Object.keys(profile).length > 0 ? { kind: 'profile', profile } : null;
  }
  if (waiting.kind === 'training' && next.kind === 'training') {
    const training = without(waiting.training, next.training);
    return Object.keys(training).length > 0 ? { kind: 'training', training } : null;
  }
  return null;
}

/** JSON with sorted keys, so equal changes read the same */
const canonical = (value: unknown): string => JSON.stringify(value, (_key, entry: unknown) => (isObject(entry) ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1))) : entry));

export interface JoinedProposal {
  proposal: DmProposal;
  /** Waiting points that stay, and those the new change replaces (whole or in part) */
  kept: ProposalItem[];
  replaced: ProposalItem[];
}

/**
 * The waiting proposal with the new points after its own. Null when every new
 * point waits already. Throws when there is no room for all of it.
 */
export function joinProposals(waiting: DmProposal | null, items: readonly ProposalItem[], message: string): JoinedProposal | null {
  const former = waiting?.items ?? [];
  const known = new Set(former.map((item) => canonical(item.change)));
  const added = items.filter((item) => !known.has(canonical(item.change)));
  if (added.length === 0) return null;
  const kept: ProposalItem[] = [];
  const replaced: ProposalItem[] = [];
  for (const item of former) {
    const change = added.reduce<BuildChange | null>((left, next) => left && besides(left, next.change), item.change);
    if (change !== item.change) replaced.push(item);
    if (change) kept.push(change === item.change ? item : { ...item, change });
  }
  const text = [waiting?.message.trim() ?? '', message.trim()].filter((part, index, all) => part && all.indexOf(part) === index).join('\n\n');
  if (kept.length + added.length > PROPOSAL_LIMITS.items) throw new Error(`One proposal holds at most ${PROPOSAL_LIMITS.items} points, and ${kept.length} wait already. Send fewer, or take the waiting proposal back first.`);
  if (text.length > PROPOSAL_LIMITS.message) throw new Error(`The message has no room beside the one that waits already (at most ${PROPOSAL_LIMITS.message} characters together). Shorten "message".`);
  return { proposal: { version: PROPOSAL_VERSION, items: [...kept, ...added], message: text }, kept, replaced };
}

export interface ProposalWords {
  build: CharacterBuild;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

/** One line per point, as the app words them */
export function pointLines(items: readonly ProposalItem[], { build, content, labels, dictionary }: ProposalWords): string[] {
  return proposalSteps(build, items).map((step) => {
    const { change, comment, label } = step.item;
    const what = change.kind === 'story' ? change.text || '(empty)' : describeChange(change, stepBuilds(step, content), { dictionary, labels, creatureName: (creature) => creature, lang: 'en' });
    const title = label || changeTitle(step, content, labels, dictionary);
    const field = change.kind === 'story' ? ` (${change.field})` : '';
    return `- ${title}${title ? `${field}: ` : ''}${what}${comment ? ` [comment: ${comment}]` : ''}`;
  });
}

/** The waiting proposal for `character_read`; empty when none waits */
export function waitingText(waiting: WaitingProposal | null, words: ProposalWords): string {
  if (!waiting) return '';
  const lines = ['', '', '## Proposal that waits (not on the sheet yet)', waiting.status === 'draft' ? 'A DM began it and has not sent it yet.' : `Its player has not answered it yet. Revision ${waiting.revision}.`];
  if (!waiting.proposal) lines.push('It was encrypted for a former DM key and cannot be read any more.');
  else {
    if (waiting.proposal.message) lines.push(`Message: ${waiting.proposal.message}`);
    lines.push(...pointLines(waiting.proposal.items, words));
  }
  return lines.join('\n');
}
