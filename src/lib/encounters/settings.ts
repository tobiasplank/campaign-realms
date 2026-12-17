/**
 * Options of the encounters module (phase E6) in campaigns.module_settings:
 * the loot mode new encounters start with and the one used by encounters
 * that don't name one (quick encounters, encounters saved before), and how
 * long players may answer a reaction prompt (G5, plan
 * 20261215_plan_encounter_gui.md), and how many reports of ended fights the
 * campaign keeps (S1b, plan 20261215_plan_session_one_feedback.md; the
 * database prunes older ones, migration encounter_reports), and whether DM
 * roles may roll hidden in a fight (S3; off by default, only owners and
 * co-owners switch it, players are told in the fight while it is on).
 */
import type { Json } from '../../types/database.types';
import { DEFAULT_LOOT_MODE, LOOT_MODES, type LootMode } from './prepared';
import { isObject } from '../validate';
import { fetchWire } from '../api/client';
import { bool, looseObject, narrowed, obj, oneOf } from '../api/wire';
import { ServerMessageError } from '../ui/serverMessage';

/** Seconds a player has to answer a reaction prompt; 0 turns the prompts off */
export const REACTION_SECONDS = [0, 10, 15, 30, 60] as const;
export type ReactionSeconds = (typeof REACTION_SECONDS)[number];
export const DEFAULT_REACTION_SECONDS: ReactionSeconds = 15;

export const toReactionSeconds = (value: unknown): ReactionSeconds | null => REACTION_SECONDS.find((seconds) => seconds === value) ?? null;

/** Reports of ended fights the campaign keeps: all, none (0) or the newest N */
export const HISTORY_KEEP = ['all', 0, 10, 25, 50, 100] as const;
export type HistoryKeep = (typeof HISTORY_KEEP)[number];
export const DEFAULT_HISTORY_KEEP: HistoryKeep = 'all';

export const toHistoryKeep = (value: unknown): HistoryKeep | null => HISTORY_KEEP.find((keep) => keep === value) ?? null;

export interface EncounterModuleSettings {
  lootMode: LootMode;
  reactionSeconds: ReactionSeconds;
  history: HistoryKeep;
  hiddenRolls: boolean;
}

/** Reads campaigns.module_settings.encounters; unknown values fall back to the defaults */
export function parseEncounterSettings(value: Json | null | undefined): EncounterModuleSettings {
  const encounters = isObject(value) && isObject(value.encounters) ? value.encounters : {};
  return {
    lootMode: LOOT_MODES.find((mode) => mode === encounters.lootMode) ?? DEFAULT_LOOT_MODE,
    reactionSeconds: toReactionSeconds(encounters.reactionSeconds) ?? DEFAULT_REACTION_SECONDS,
    history: toHistoryKeep(encounters.history) ?? DEFAULT_HISTORY_KEEP,
    hiddenRolls: encounters.hiddenRolls === true,
  };
}

/** DM roles change the module options */
export async function saveEncounterSettings(campaignId: string, settings: EncounterModuleSettings): Promise<EncounterModuleSettings> {
  const init = { method: 'PATCH', body: JSON.stringify(settings) };
  const body = await fetchWire(`/api/campaigns/${campaignId}/encounter-settings`, init, looseObject({ settings: obj({ lootMode: oneOf(LOOT_MODES), reactionSeconds: narrowed(toReactionSeconds), history: narrowed(toHistoryKeep), hiddenRolls: bool }) }), (_status, message) => new ServerMessageError(message ?? ''), {
    requireSuccess: true,
  });
  return body.settings;
}
