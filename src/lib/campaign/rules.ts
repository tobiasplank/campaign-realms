/**
 * Campaign rules for characters (plan section 6.5), stored in
 * `campaigns.character_rules`. The database checks the shape; the character
 * wizard and the DM review apply the rules through the rules engine.
 *
 * In a campaign, `rolled` means rolling in the campaign's dice stream, never
 * locally in the wizard: nobody can verify local rolls.
 */
import type { Json } from '../../types/database.types';
import { ABILITY_METHODS, type AbilityMethod } from '../rules/srd521/types';
import { MAX_LEVEL, MIN_LEVEL, type RulesOptions } from '../rules/srd521/validate';

export interface CampaignCharacterRules {
  /** Allowed methods for ability scores, at least one */
  abilityMethods: AbilityMethod[];
  maxStartingLevel: number;
  /** Whether characters may use campaign content */
  homebrew: boolean;
  /** Whether characters may take levels in further classes (phase 14, off by default) */
  multiclass: boolean;
}

export const DEFAULT_CHARACTER_RULES: CampaignCharacterRules = {
  abilityMethods: ['standard-array', 'point-buy'],
  maxStartingLevel: 1,
  homebrew: true,
  multiclass: false,
};

const isMethod = (value: unknown): value is AbilityMethod => (ABILITY_METHODS as readonly unknown[]).includes(value);

/** Validates untrusted input (API bodies); null when invalid */
export function parseCharacterRulesInput(value: unknown): CampaignCharacterRules | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { abilityMethods, maxStartingLevel, homebrew, multiclass } = value as Record<string, unknown>;
  if (!Array.isArray(abilityMethods) || abilityMethods.length === 0 || !abilityMethods.every(isMethod)) return null;
  if (new Set(abilityMethods).size !== abilityMethods.length) return null;
  if (!Number.isInteger(maxStartingLevel) || (maxStartingLevel as number) < MIN_LEVEL || (maxStartingLevel as number) > MAX_LEVEL) return null;
  if (typeof homebrew !== 'boolean') return null;
  // Optional: rules stored before phase 14 have no multiclass key.
  if (multiclass !== undefined && typeof multiclass !== 'boolean') return null;
  // Stored in the canonical order, so comparing two rule sets is simple.
  return {
    abilityMethods: ABILITY_METHODS.filter((method) => abilityMethods.includes(method)),
    maxStartingLevel: maxStartingLevel as number,
    homebrew,
    multiclass: multiclass === true,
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
  rollsInStream: true,
});

/** Methods that don't need the dice stream */
export const LOCAL_ABILITY_METHODS: readonly AbilityMethod[] = ['standard-array', 'point-buy'];

/**
 * Options for the character wizard in a campaign. Rolling in the dice stream
 * isn't built yet and local rolls don't count in a campaign, so the wizard
 * offers only the allowed methods without `rolled`. The campaign wizard
 * requires at least one of them.
 */
export const wizardRulesOptions = (rules: CampaignCharacterRules): RulesOptions => ({
  maxStartingLevel: rules.maxStartingLevel,
  abilityMethods: rules.abilityMethods.filter((method) => LOCAL_ABILITY_METHODS.includes(method)),
  homebrew: rules.homebrew,
  multiclass: rules.multiclass,
});
