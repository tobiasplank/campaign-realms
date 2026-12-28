/**
 * Campaign rules for characters (plan section 6.5), stored in
 * `campaigns.character_rules`. The database checks the shape; the character
 * wizard and the DM review apply the rules through the rules engine.
 *
 * In a campaign, `rolled` means rolling in the campaign's dice stream, never
 * locally in the wizard: nobody can verify local rolls.
 */
import type { ConformRules } from '../rules/srd521/conform';
import type { Json } from '../../types/database.types';
import { ABILITY_METHODS, ADVANCEMENTS, type AbilityMethod, type Advancement } from '../rules/srd521/types';
import { MAX_LEVEL, MIN_LEVEL } from '../rules/srd521/levels';
import type { RulesOptions } from '../rules/srd521/validate';
import { FREE_TEXT_ITEM_RULES, type FreeTextItemRule } from './freeTextRule';
import { hasOnly, isInt, isObject } from '../validate';

export interface CampaignCharacterRules {
  /** Allowed methods for ability scores, at least one */
  abilityMethods: AbilityMethod[];
  maxStartingLevel: number;
  /** Whether characters may use campaign content */
  homebrew: boolean;
  /** Whether characters may take levels in further classes (phase 14, off by default) */
  multiclass: boolean;
  /** How characters gain levels (plan 20261206_plan_level_up.md, section 1) */
  advancement: Advancement;
  /** What players may do themselves; always `none` with `free`, `trusted` only with `xp` */
  playerAdvancement: PlayerAdvancement;
  /** Who may create items without rules values (everyone by default; plan 06, D38) */
  freeTextItems: FreeTextItemRule;
  /** Players may ask for real items (plan 20261221_plan_next_stage/06_text_items.md, phase 6) */
  itemRequests: boolean;
}

export const PLAYER_ADVANCEMENTS = ['none', 'propose', 'trusted'] as const;
export type PlayerAdvancement = (typeof PLAYER_ADVANCEMENTS)[number];

/** Player freedoms a kind of advancement offers */
export const playerAdvancementsFor = (advancement: Advancement): readonly PlayerAdvancement[] =>
  advancement === 'free' ? [] : advancement === 'xp' ? PLAYER_ADVANCEMENTS : ['none', 'propose'];

/**
 * Brings `playerAdvancement` in line with `advancement`: `none` when the
 * kind of advancement doesn't offer the chosen freedom (`free`, or
 * `trusted` without XP).
 */
export function fitPlayerAdvancement(advancement: Advancement, player: PlayerAdvancement): PlayerAdvancement {
  return playerAdvancementsFor(advancement).includes(player) ? player : 'none';
}

export const DEFAULT_CHARACTER_RULES: CampaignCharacterRules = {
  abilityMethods: ['standard-array', 'point-buy', 'manual'],
  maxStartingLevel: 1,
  homebrew: true,
  multiclass: false,
  advancement: 'milestone',
  playerAdvancement: 'none',
  freeTextItems: 'everyone',
  itemRequests: true,
};

const isMethod = (value: unknown): value is AbilityMethod => (ABILITY_METHODS as readonly unknown[]).includes(value);
const isAdvancement = (value: unknown): value is Advancement => (ADVANCEMENTS as readonly unknown[]).includes(value);
const isPlayerAdvancement = (value: unknown): value is PlayerAdvancement => (PLAYER_ADVANCEMENTS as readonly unknown[]).includes(value);
const isFreeTextItemRule = (value: unknown): value is FreeTextItemRule => (FREE_TEXT_ITEM_RULES as readonly unknown[]).includes(value);

/** Validates untrusted input (API bodies); null when invalid */
/** The keys a rule set may hold (the database checks the same list) */
const RULE_KEYS = ['abilityMethods', 'maxStartingLevel', 'homebrew', 'multiclass', 'advancement', 'playerAdvancement', 'freeTextItems', 'itemRequests'] as const;

export function parseCharacterRulesInput(value: unknown): CampaignCharacterRules | null {
  if (!isObject(value) || !hasOnly(value, RULE_KEYS)) return null;
  const { abilityMethods, maxStartingLevel, homebrew, multiclass, advancement, playerAdvancement, freeTextItems, itemRequests } = value;
  if (!Array.isArray(abilityMethods) || abilityMethods.length === 0 || !abilityMethods.every(isMethod)) return null;
  if (new Set(abilityMethods).size !== abilityMethods.length) return null;
  if (!isInt(maxStartingLevel, MIN_LEVEL, MAX_LEVEL)) return null;
  if (typeof homebrew !== 'boolean') return null;
  // Optional: rules stored before phase 14 have no multiclass key.
  if (multiclass !== undefined && typeof multiclass !== 'boolean') return null;
  // Optional: rules stored before level advancement count as milestones, players without freedoms.
  if (advancement !== undefined && !isAdvancement(advancement)) return null;
  if (playerAdvancement !== undefined && !isPlayerAdvancement(playerAdvancement)) return null;
  // Optional: rules stored before the inventory ledger follow the default (everyone).
  if (freeTextItems !== undefined && !isFreeTextItemRule(freeTextItems)) return null;
  // Optional: rules stored before requests allow them.
  if (itemRequests !== undefined && typeof itemRequests !== 'boolean') return null;
  const kind = advancement ?? 'milestone';
  const player = playerAdvancement ?? 'none';
  if (player !== 'none' && fitPlayerAdvancement(kind, player) !== player) return null;
  // Stored in the canonical order, so comparing two rule sets is simple.
  return {
    abilityMethods: ABILITY_METHODS.filter((method) => abilityMethods.includes(method)),
    maxStartingLevel,
    homebrew,
    multiclass: multiclass === true,
    advancement: kind,
    playerAdvancement: player,
    freeTextItems: freeTextItems ?? 'everyone',
    itemRequests: itemRequests !== false,
  };
}

/** Reads the database column; anything unexpected falls back to the defaults */
export function parseCharacterRules(value: Json | null | undefined): CampaignCharacterRules {
  return parseCharacterRulesInput(value) ?? { ...DEFAULT_CHARACTER_RULES, abilityMethods: [...DEFAULT_CHARACTER_RULES.abilityMethods] };
}

/** Options for `validateCharacterBuild` in a campaign */
export const toRulesOptions = (rules: CampaignCharacterRules): RulesOptions => ({
  maxStartingLevel: rules.maxStartingLevel,
  abilityMethods: rules.abilityMethods,
  homebrew: rules.homebrew,
  multiclass: rules.multiclass,
});

/**
 * Whether a character is past the starting level check: a DM approved it
 * before, or it belongs to a DM role, whose characters need no approval.
 * `approval`: kind of its approval state, null while unknown. One that could
 * not be read counts as given, so nobody is told about a level that may have
 * been approved long ago.
 */
export const hasJoined = (ownerIsDm: boolean, approval: 'pending' | 'approved' | 'changed' | 'unread' | null): boolean => ownerIsDm || (approval !== null && approval !== 'pending');

/**
 * Options for checking a sheet in its campaign. The starting level holds
 * until the first approval; levels gained by playing are no open point.
 */
export const toCheckOptions = (rules: CampaignCharacterRules, joined: boolean): RulesOptions => ({
  ...toRulesOptions(rules),
  ...(joined ? { maxStartingLevel: undefined } : {}),
});

/**
 * Rules the alignment checks (rules/srd521/conform.ts). `joining`: a
 * character entering the campaign is held to the starting level; one that
 * already plays in it keeps the levels it gained.
 */
export const toConformRules = (rules: CampaignCharacterRules, joining: boolean): ConformRules => ({
  abilityMethods: rules.abilityMethods,
  multiclass: rules.multiclass,
  homebrew: rules.homebrew,
  maxLevel: joining ? rules.maxStartingLevel : null,
});

/**
 * Options for the character wizard in a campaign: the same as for the
 * review. Rolled scores and hit points go through the campaign's dice
 * stream (src/lib/campaign/rollStream.ts).
 */
export const wizardRulesOptions = toRulesOptions;
