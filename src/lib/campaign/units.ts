/**
 * The campaign's unit system (plan 20261215_plan_campaign_units.md):
 * `campaigns.module_settings.units` holds 'metric' or 'imperial'; without it
 * every member sees the units of their language. Plaintext like the other
 * module options: a mode name, no campaign content.
 */
import type { Json } from '../../types/database.types';
import { isObject } from '../validate';
import { parseUnitSystem, type UnitSystem } from '../ui/units';

/** The choice in `module_settings`; undefined means "by language" */
export function campaignUnitSystem(moduleSettings: Json | null | undefined): UnitSystem | undefined {
  return isObject(moduleSettings) ? parseUnitSystem(moduleSettings.units) : undefined;
}

/** The choice the settings form offers: a unit system or the language's */
export const UNIT_CHOICES = ['language', 'metric', 'imperial'] as const;
export type UnitChoice = (typeof UNIT_CHOICES)[number];

export const parseUnitChoice = (raw: unknown): UnitChoice | undefined => UNIT_CHOICES.find((choice) => choice === raw);

/** `module_settings` with the choice applied; 'language' removes the key */
export function withUnitChoice(moduleSettings: Json | null | undefined, choice: UnitChoice): { [key: string]: Json | undefined } {
  const { units: _previous, ...rest } = isObject(moduleSettings) ? moduleSettings : {};
  return choice === 'language' ? rest : { ...rest, units: choice };
}
