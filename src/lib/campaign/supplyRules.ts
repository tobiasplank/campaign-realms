/**
 * The campaign rules "use up ammunition" and "use up provisions" (Goobi,
 * 2026-12-31): `campaigns.module_settings.suppliesOff` lists what the
 * campaign doesn't keep track of; without the key both count, as before.
 * Plaintext like the units beside it: names of rules, no campaign content.
 *
 * The one place that answers whether supplies count:
 * - views ask `useSupplies` (src/components/character/useSupplies.ts), which
 *   hears of a change while the page is open,
 * - whoever books a rest, a journey or a day asks `loadSupplies`
 *   (supplyRulesPage.ts) right before.
 */
import type { Json } from '../../types/database.types';
import { hasOnly, isObject } from '../validate';

export const SUPPLIES = ['ammunition', 'food'] as const;
export type Supply = (typeof SUPPLIES)[number];
/** Whether each of them counts; `food` means eating and drinking */
export type SupplyRules = Readonly<Record<Supply, boolean>>;

/** Everything counts: the default, and what holds outside campaigns */
export const ALL_SUPPLIES: SupplyRules = { ammunition: true, food: true };

const without = (off: (supply: Supply) => boolean): SupplyRules => ({ ammunition: !off('ammunition'), food: !off('food') });

/** The rules in `module_settings`; anything unexpected counts */
export function supplyRules(moduleSettings: Json | null | undefined): SupplyRules {
  const off = isObject(moduleSettings) ? moduleSettings.suppliesOff : null;
  return Array.isArray(off) ? without((supply) => off.includes(supply)) : ALL_SUPPLIES;
}

export const suppliesOff = (rules: SupplyRules): Supply[] => SUPPLIES.filter((supply) => !rules[supply]);

/** `module_settings` with the rules applied; only what is off is stored */
export function withSupplyRules(moduleSettings: Json | null | undefined, rules: SupplyRules): { [key: string]: Json | undefined } {
  const { suppliesOff: _previous, ...rest } = isObject(moduleSettings) ? moduleSettings : {};
  const off = suppliesOff(rules);
  return off.length > 0 ? { ...rest, suppliesOff: off } : rest;
}

/** What the settings form and the API send; null for anything unexpected */
export function parseSupplyRules(raw: unknown): SupplyRules | null {
  if (!isObject(raw) || !hasOnly(raw, SUPPLIES)) return null;
  const { ammunition, food } = raw;
  return typeof ammunition === 'boolean' && typeof food === 'boolean' ? { ammunition, food } : null;
}

/** Attributes of `<html>` on pages of a campaign; read back by `pageSupplies` (supplyRulesPage.ts) */
export const supplyAttributes = (of: { campaignId: string; rules: SupplyRules } | undefined) =>
  of ? { 'data-supplies-of': of.campaignId, 'data-supplies-off': suppliesOff(of.rules).join(' ') || undefined } : {};
