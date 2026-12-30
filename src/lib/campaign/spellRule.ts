/**
 * The campaign rule "change spells only after a rest" (Goobi, 2026-12-29):
 * `campaigns.module_settings.spellChanges` holds 'after-rest' while it is on;
 * without it players change their prepared spells whenever they like, as
 * before. DM roles are never held to it. Plaintext like the units beside it: a mode
 * name, no campaign content.
 */
import type { Json } from '../../types/database.types';
import { isObject } from '../validate';

const AFTER_REST = 'after-rest';

/** Whether players of the campaign change prepared spells only after a rest; anything unexpected is off */
export const spellsOnlyAfterRest = (moduleSettings: Json | null | undefined): boolean => isObject(moduleSettings) && moduleSettings.spellChanges === AFTER_REST;

/** `module_settings` with the rule switched; off removes the key */
export function withSpellsAfterRest(moduleSettings: Json | null | undefined, on: boolean): { [key: string]: Json | undefined } {
  const { spellChanges: _previous, ...rest } = isObject(moduleSettings) ? moduleSettings : {};
  return on ? { ...rest, spellChanges: AFTER_REST } : rest;
}
