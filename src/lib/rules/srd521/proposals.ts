/**
 * Proposals from the character takeover (plan section 7.11, phase 10c).
 *
 * A DM role resolves the problems of a character as single points; each
 * point changes one decision of the build (or only explains what the player
 * should do). The player confirms or declines every point; only confirmed
 * points are applied, by the player's own client.
 *
 * The assistant writes the same proposals for whole sheets (`character_update`,
 * plan 20261222_plan_assistant_reading_and_book_content.md, step 6): final
 * ability scores, a choice as a whole and story texts.
 *
 * Both parts are decrypted from data another person wrote, so the parsers
 * are strict.
 */
import { ABILITIES, type Ability } from '../../srd/schema.ts';
import { SCORE_MAX, SCORE_MIN } from './abilities.ts';
import { isBuildRef, isChoiceId, isPickValue, LIFESTYLES, LIMITS, parseCharacterProfile, parseTraining, PROFILE_FIELDS, STORY_FIELDS, type CharacterProfile, type Lifestyle, type ProfileField, type StoryField } from './parse.ts';
import { MAX_LEVEL, MIN_LEVEL } from './validate.ts';
import { isInt, isObject } from '../../validate.ts';
import { ALIGNMENTS, type AbilityScores, type Alignment, type CharacterBuild, type ExtraTraining } from './types.ts';
import { addCompanion, isCompanionCreature, isCompanionName, type Companion } from './companions.ts';

export const PROPOSAL_VERSION = 1;
export const PROPOSAL_LIMITS = { items: 100, comment: 1000, message: 2000, label: 300, picks: 50 } as const;

const FIELDS = ['class', 'background', 'species'] as const;
export type BuildField = (typeof FIELDS)[number];

export type BuildChange =
  /** `reset`: the picks of the former class, background or species go with it (as in the wizard) */
  | { kind: 'field'; field: BuildField; to: string; reset?: true }
  | { kind: 'pick'; slotId: string; from: string | null; to: string }
  | { kind: 'level'; to: number }
  /** Takes picks out of a choice that has too many */
  | { kind: 'remove'; slotId: string; picks: string[] }
  /** All picks of a choice at once; an empty list opens it again */
  | { kind: 'choice'; slotId: string; picks: string[] }
  /** Ability scores typed in as final values: they hold the increases of background and species, feats still add theirs */
  | { kind: 'abilities'; base: AbilityScores }
  /** The background's increases (+2 and +1, or +1 three times) */
  | { kind: 'background-bonus'; bonus: Partial<Record<Ability, number>> }
  /** Text for a story field; not part of the build, replaces the field in the story section */
  | { kind: 'story'; field: StoryField; text: string }
  | { kind: 'alignment'; to: Alignment }
  /** Short facts of the story section (age, height, faith, lifestyle, ...); an empty text clears the field. Not part of the build */
  | { kind: 'profile'; profile: ProfilePatch }
  /** Proficiencies the DM adds; each list named replaces the added ones of its kind, an empty one takes them back */
  | { kind: 'training'; training: ExtraTraining }
  /** No change by the DM: the player decides (explained in the comment) */
  | { kind: 'note' }
  /** The DM assigns a companion (companions.ts); not part of the build, added to the sheet's companion list */
  | { kind: 'companion'; creature: string; name: string };

/** Changed profile fields; an empty text clears one */
export type ProfilePatch = { [K in ProfileField]?: string } & { lifestyle?: Lifestyle | '' };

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
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every((key) => keys.includes(key));
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;

/** A new proposal item id; `random` is injected in tests ([TEST-5]) */
export const newItemId = (random: () => number = Math.random): string => random().toString(36).slice(2, 12) || 'item';

/** At least one known field, each within the limits of the profile */
export function parseProfilePatch(value: unknown): ProfilePatch | null {
  if (!isObject(value) || !hasOnly(value, [...PROFILE_FIELDS, 'lifestyle']) || Object.keys(value).length === 0) return null;
  const { lifestyle, ...texts } = value;
  if (parseCharacterProfile({ ...texts, ...(lifestyle === undefined || lifestyle === '' ? {} : { lifestyle }) }) === null) return null;
  const patch: ProfilePatch = {};
  for (const field of PROFILE_FIELDS) {
    const text = texts[field];
    if (typeof text === 'string') patch[field] = text.trim();
  }
  const style = lifestyle === '' ? '' : LIFESTYLES.find((name) => name === lifestyle);
  return { ...patch, ...(style !== undefined ? { lifestyle: style } : {}) };
}

/** The profile with a patch applied; cleared fields go */
export function patchProfile(profile: CharacterProfile | undefined, patch: ProfilePatch): CharacterProfile {
  return Object.fromEntries(Object.entries({ ...profile, ...patch }).filter(([, value]) => value !== '')) as CharacterProfile;
}

function parseChange(value: unknown): BuildChange | null {
  if (!isObject(value)) return null;
  switch (value.kind) {
    case 'field':
      return hasOnly(value, ['kind', 'field', 'to', 'reset']) && (FIELDS as readonly unknown[]).includes(value.field) && isBuildRef(value.to) && (value.reset === undefined || value.reset === true)
        ? { kind: 'field', field: value.field as BuildField, to: value.to, ...(value.reset ? { reset: true as const } : {}) }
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
    case 'choice': {
      if (!hasOnly(value, ['kind', 'slotId', 'picks']) || !isChoiceId(value.slotId) || !Array.isArray(value.picks)) return null;
      const picks: unknown[] = value.picks;
      return picks.length <= PROPOSAL_LIMITS.picks && picks.every(isPickValue) ? { kind: 'choice', slotId: value.slotId, picks: picks as string[] } : null;
    }
    case 'abilities': {
      const base = hasOnly(value, ['kind', 'base']) && isObject(value.base) && hasOnly(value.base, ABILITIES) ? value.base : null;
      if (!base || !ABILITIES.every((ability) => isInt(base[ability], SCORE_MIN, SCORE_MAX))) return null;
      return { kind: 'abilities', base: Object.fromEntries(ABILITIES.map((ability) => [ability, base[ability]])) as AbilityScores };
    }
    case 'background-bonus': {
      const bonus = hasOnly(value, ['kind', 'bonus']) && isObject(value.bonus) && hasOnly(value.bonus, ABILITIES) ? value.bonus : null;
      return bonus && Object.values(bonus).every((points) => isInt(points, 1, 2)) ? { kind: 'background-bonus', bonus: bonus as Partial<Record<Ability, number>> } : null;
    }
    case 'story': {
      const field = STORY_FIELDS.find((name) => name === value.field);
      return hasOnly(value, ['kind', 'field', 'text']) && field && isText(value.text, LIMITS.storyField) ? { kind: 'story', field, text: value.text } : null;
    }
    case 'alignment': {
      const to = ALIGNMENTS.find((name) => name === value.to);
      return hasOnly(value, ['kind', 'to']) && to ? { kind: 'alignment', to } : null;
    }
    case 'profile': {
      const profile = hasOnly(value, ['kind', 'profile']) ? parseProfilePatch(value.profile) : null;
      return profile ? { kind: 'profile', profile } : null;
    }
    case 'training': {
      const training = hasOnly(value, ['kind', 'training']) ? parseTraining(value.training, true) : null;
      return training ? { kind: 'training', training } : null;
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
    case 'field': {
      if (!change.reset) return { ...build, [change.field]: change.to };
      const choices = Object.fromEntries(Object.entries(build.choices).filter(([id]) => !id.startsWith(`${change.field}.`)));
      return { ...build, [change.field]: change.to, choices, ...(change.field === 'background' ? { backgroundBonus: {} } : {}) };
    }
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
    case 'choice': {
      const { [change.slotId]: _former, ...others } = build.choices;
      return { ...build, choices: change.picks.length > 0 ? { ...others, [change.slotId]: [...change.picks] } : others };
    }
    case 'abilities':
      return { ...build, abilities: { method: 'manual', base: { ...change.base }, final: true }, backgroundBonus: {} };
    case 'background-bonus':
      return { ...build, backgroundBonus: { ...change.bonus } };
    case 'alignment':
      return { ...build, alignment: change.to };
    case 'training': {
      const { training: former, ...rest } = build;
      const lists = Object.entries({ ...former, ...change.training }).filter(([, refs]) => refs.length > 0);
      return lists.length > 0 ? { ...rest, training: Object.fromEntries(lists) } : rest;
    }
    case 'note':
    case 'companion':
    case 'profile':
    case 'story':
      return build;
  }
}

/** Applies the accepted items in proposal order */
export function applyAccepted(build: CharacterBuild, proposal: DmProposal, accepted: ReadonlySet<string>): CharacterBuild {
  return proposal.items.reduce((next, item) => (accepted.has(item.id) ? applyChange(next, item.change) : next), build);
}

/** Changes that change the build; notes, companions, story texts and profile facts don't */
export const changesBuild = (change: BuildChange): boolean => change.kind !== 'note' && change.kind !== 'companion' && change.kind !== 'story' && change.kind !== 'profile';

/** The accepted profile facts; the last one of a field counts */
export const acceptedProfile = (proposal: DmProposal, accepted: ReadonlySet<string>): ProfilePatch =>
  proposal.items.reduce<ProfilePatch>((patch, item) => (accepted.has(item.id) && item.change.kind === 'profile' ? { ...patch, ...item.change.profile } : patch), {});

/** The accepted story texts by field; the last one of a field counts */
export function acceptedStory(proposal: DmProposal, accepted: ReadonlySet<string>): Partial<Record<StoryField, string>> {
  const fields: Partial<Record<StoryField, string>> = {};
  for (const item of proposal.items) if (accepted.has(item.id) && item.change.kind === 'story') fields[item.change.field] = item.change.text;
  return fields;
}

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
