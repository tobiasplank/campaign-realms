/**
 * Proposals from the character takeover (plan section 7.11, phase 10c).
 *
 * A DM role resolves the problems of a character as single points; each
 * point changes one decision of the build (or only explains what the player
 * should do). The player confirms or declines every point; only confirmed
 * points are applied, by the player's own client.
 *
 * Both parts are decrypted from data another person wrote, so the parsers
 * are strict.
 */
import { isBuildRef, isChoiceId, isPickValue } from './parse.ts';
import { MAX_LEVEL, MIN_LEVEL } from './validate.ts';
import type { CharacterBuild } from './types.ts';
import { addCompanion, isCompanionCreature, isCompanionName, type Companion } from './companions.ts';

export const PROPOSAL_VERSION = 1;
export const PROPOSAL_LIMITS = { items: 100, comment: 1000, message: 2000, label: 300, picks: 50 } as const;

const FIELDS = ['class', 'background', 'species'] as const;
export type BuildField = (typeof FIELDS)[number];

export type BuildChange =
  | { kind: 'field'; field: BuildField; to: string }
  | { kind: 'pick'; slotId: string; from: string | null; to: string }
  | { kind: 'level'; to: number }
  /** Takes picks out of a choice that has too many */
  | { kind: 'remove'; slotId: string; picks: string[] }
  /** No change by the DM: the player decides (explained in the comment) */
  | { kind: 'note' }
  /** The DM assigns a companion (companions.ts); not part of the build, added to the sheet's companion list */
  | { kind: 'companion'; creature: string; name: string };

export interface ProposalItem {
  id: string;
  /** Code and path of the problem the item resolves (takeover progress) */
  key?: string;
  /** The problem as the DM saw it (message text in the DM's language) */
  label: string;
  change: BuildChange;
  comment: string;
}

export interface DmProposal {
  version: typeof PROPOSAL_VERSION;
  items: ProposalItem[];
  /** Message to the player */
  message: string;
}

export interface ProposalAnswer {
  id: string;
  accepted: boolean;
  comment: string;
}

export interface PlayerAnswers {
  version: typeof PROPOSAL_VERSION;
  answers: ProposalAnswer[];
}

const ITEM_ID = /^[a-z0-9]{1,24}$/;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;

/** A new proposal item id; `random` is injected in tests ([TEST-5]) */
export const newItemId = (random: () => number = Math.random): string => random().toString(36).slice(2, 12) || 'item';

function parseChange(value: unknown): BuildChange | null {
  if (!isObject(value)) return null;
  switch (value.kind) {
    case 'field':
      return hasOnly(value, ['kind', 'field', 'to']) && (FIELDS as readonly unknown[]).includes(value.field) && isBuildRef(value.to)
        ? { kind: 'field', field: value.field as BuildField, to: value.to }
        : null;
    case 'pick':
      return hasOnly(value, ['kind', 'slotId', 'from', 'to']) && isChoiceId(value.slotId) && (value.from === null || isPickValue(value.from)) && isPickValue(value.to)
        ? { kind: 'pick', slotId: value.slotId, from: value.from as string | null, to: value.to }
        : null;
    case 'level':
      return hasOnly(value, ['kind', 'to']) && Number.isInteger(value.to) && (value.to as number) >= MIN_LEVEL && (value.to as number) <= MAX_LEVEL
        ? { kind: 'level', to: value.to as number }
        : null;
    case 'remove': {
      if (!hasOnly(value, ['kind', 'slotId', 'picks']) || !isChoiceId(value.slotId) || !Array.isArray(value.picks)) return null;
      const picks = value.picks;
      if (picks.length === 0 || picks.length > PROPOSAL_LIMITS.picks || !picks.every(isPickValue) || new Set(picks).size !== picks.length) return null;
      return { kind: 'remove', slotId: value.slotId, picks: picks as string[] };
    }
    case 'note':
      return hasOnly(value, ['kind']) ? { kind: 'note' } : null;
    case 'companion':
      return hasOnly(value, ['kind', 'creature', 'name']) && isCompanionCreature(value.creature) && isCompanionName(value.name)
        ? { kind: 'companion', creature: value.creature, name: value.name }
        : null;
    default:
      return null;
  }
}

export function parseDmProposal(value: unknown): DmProposal | null {
  if (!isObject(value) || !hasOnly(value, ['version', 'items', 'message']) || value.version !== PROPOSAL_VERSION) return null;
  if (!isText(value.message, PROPOSAL_LIMITS.message) || !Array.isArray(value.items) || value.items.length > PROPOSAL_LIMITS.items) return null;
  const items: ProposalItem[] = [];
  const ids = new Set<string>();
  for (const item of value.items) {
    if (!isObject(item) || !hasOnly(item, ['id', 'key', 'label', 'change', 'comment'])) return null;
    if (item.key !== undefined && !isText(item.key, PROPOSAL_LIMITS.label)) return null;
    if (typeof item.id !== 'string' || !ITEM_ID.test(item.id) || ids.has(item.id)) return null;
    if (!isText(item.label, PROPOSAL_LIMITS.label) || !isText(item.comment, PROPOSAL_LIMITS.comment)) return null;
    const change = parseChange(item.change);
    if (!change) return null;
    ids.add(item.id);
    items.push({ id: item.id, ...(typeof item.key === 'string' ? { key: item.key } : {}), label: item.label, change, comment: item.comment });
  }
  return { version: PROPOSAL_VERSION, items, message: value.message };
}

export function parsePlayerAnswers(value: unknown): PlayerAnswers | null {
  if (!isObject(value) || !hasOnly(value, ['version', 'answers']) || value.version !== PROPOSAL_VERSION) return null;
  if (!Array.isArray(value.answers) || value.answers.length > PROPOSAL_LIMITS.items) return null;
  const answers: ProposalAnswer[] = [];
  for (const answer of value.answers) {
    if (!isObject(answer) || !hasOnly(answer, ['id', 'accepted', 'comment'])) return null;
    if (typeof answer.id !== 'string' || !ITEM_ID.test(answer.id) || typeof answer.accepted !== 'boolean' || !isText(answer.comment, PROPOSAL_LIMITS.comment)) return null;
    answers.push({ id: answer.id, accepted: answer.accepted, comment: answer.comment });
  }
  return { version: PROPOSAL_VERSION, answers };
}

/** The build with one change applied (a copy) */
export function applyChange(build: CharacterBuild, change: BuildChange): CharacterBuild {
  switch (change.kind) {
    case 'field':
      return { ...build, [change.field]: change.to };
    case 'level':
      return { ...build, level: change.to };
    case 'pick': {
      const current = build.choices[change.slotId] ?? [];
      const index = change.from === null ? -1 : current.indexOf(change.from);
      const next = index >= 0 ? current.map((pick, i) => (i === index ? change.to : pick)) : [...current, change.to];
      return { ...build, choices: { ...build.choices, [change.slotId]: next } };
    }
    case 'remove': {
      const current = build.choices[change.slotId] ?? [];
      return { ...build, choices: { ...build.choices, [change.slotId]: current.filter((pick) => !change.picks.includes(pick)) } };
    }
    case 'note':
    case 'companion':
      return build;
  }
}

/** Applies the accepted items in proposal order */
export function applyAccepted(build: CharacterBuild, proposal: DmProposal, accepted: ReadonlySet<string>): CharacterBuild {
  return proposal.items.reduce((next, item) => (accepted.has(item.id) ? applyChange(next, item.change) : next), build);
}

/** Changes that change the build; notes and companions don't */
export const changesBuild = (change: BuildChange): boolean => change.kind !== 'note' && change.kind !== 'companion';

/**
 * The companion list with the accepted companions of a proposal added, in
 * proposal order. The item id becomes the companion id, so answering again
 * doesn't add a companion twice.
 */
export function acceptedCompanions(list: readonly Companion[], proposal: DmProposal, accepted: ReadonlySet<string>): Companion[] {
  return proposal.items.reduce<Companion[]>(
    (next, item) => (accepted.has(item.id) && item.change.kind === 'companion' ? addCompanion(next, item.change.creature, item.change.name, item.id) : next),
    [...list],
  );
}
