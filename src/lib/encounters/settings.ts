/**
 * Options of the encounters module (phase E6) in campaigns.module_settings.
 * Since P8.3 (plan 20261219_plan_ui_feedback_round.md) every encounter picks
 * its loot mode in the wizard; the stored `lootMode` only stays as the mode
 * of encounters saved before without one. How long players may answer a
 * reaction prompt (G5, plan 20261215_plan_encounter_gui.md) and how many
 * reports of ended fights the campaign keeps (S1b, plan
 * 20261215_plan_session_one_feedback.md; the database prunes older ones,
 * migration encounter_reports) are campaign settings (settings wizard,
 * modules step). Whether DM roles roll hidden (S3; off by default, players
 * are told in the fight while it is on) is switched by DM roles in the fight.
 * The numbers of pursuits stand in pursuitRules.ts.
 */
import type { Json } from '../../types/database.types';
import { DEFAULT_LOOT_MODE, LOOT_MODES, type LootMode } from './prepared';
import { changedRules, DEFAULT_PURSUIT_RULES, parsePursuitRules, type PursuitRules } from './pursuitRules';
import { isObject, objectWith } from '../validate';
import { fetchWire } from '../api/client';
import { bool, looseObject, narrowed } from '../api/wire';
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

/** The options of the campaign settings wizard */
export interface EncounterOptions {
  reactionSeconds: ReactionSeconds;
  history: HistoryKeep;
  /** Numbers of pursuits (plan 20261221/05, phase 2); older pages don't send them, the stored ones then stay */
  pursuit?: PursuitRules;
}

export const DEFAULT_ENCOUNTER_OPTIONS: EncounterOptions = { reactionSeconds: DEFAULT_REACTION_SECONDS, history: DEFAULT_HISTORY_KEEP, pursuit: { ...DEFAULT_PURSUIT_RULES } };

/** Reads the options from a request or a draft; null on unknown keys or values */
export function parseEncounterOptionsInput(value: unknown): EncounterOptions | null {
  const fields = objectWith(value, ['reactionSeconds', 'history', 'pursuit']);
  if (!fields) return null;
  const reactionSeconds = toReactionSeconds(fields.reactionSeconds);
  const history = toHistoryKeep(fields.history);
  const pursuit = fields.pursuit === undefined ? undefined : parsePursuitRules(fields.pursuit);
  return reactionSeconds === null || history === null || pursuit === null ? null : { reactionSeconds, history, ...(pursuit ? { pursuit } : {}) };
}

type ModuleSettings = { [key: string]: Json | undefined };

function withEncounters(moduleSettings: Json | null | undefined, change: { [key: string]: Json }): ModuleSettings {
  const current = isObject(moduleSettings) ? moduleSettings : {};
  const encounters = isObject(current.encounters) ? current.encounters : {};
  return { ...current, encounters: { ...encounters, ...change } };
}

/** module_settings with the wizard's options; the other encounter values stay */
export const withEncounterOptions = (moduleSettings: Json | null | undefined, options: EncounterOptions): ModuleSettings =>
  withEncounters(moduleSettings, { reactionSeconds: options.reactionSeconds, history: options.history, ...(options.pursuit ? { pursuit: changedRules(options.pursuit) } : {}) });

/** module_settings with hidden DM rolls switched; the other encounter values stay */
export const withHiddenRolls = (moduleSettings: Json | null | undefined, on: boolean): ModuleSettings => withEncounters(moduleSettings, { hiddenRolls: on });

/** DM roles switch hidden rolls during a fight */
export async function saveHiddenRolls(campaignId: string, on: boolean): Promise<boolean> {
  const init = { method: 'PATCH', body: JSON.stringify({ hiddenRolls: on }) };
  const body = await fetchWire(`/api/campaigns/${campaignId}/encounter-settings`, init, looseObject({ hiddenRolls: bool }), (status, message) => new ServerMessageError(message ?? '', status), {
    requireSuccess: true,
  });
  return body.hiddenRolls;
}

/** What an open fight follows live */
export type FightSettings = Pick<EncounterModuleSettings, 'hiddenRolls' | 'reactionSeconds'> & { pursuitRules: PursuitRules };

const fightSettingsWire = looseObject({ hiddenRolls: bool, reactionSeconds: narrowed(toReactionSeconds), pursuitRules: narrowed(parsePursuitRules) });

/** Members read the current values, so an open fight follows a change */
export async function loadFightSettings(campaignId: string): Promise<FightSettings> {
  const { hiddenRolls, reactionSeconds, pursuitRules } = await fetchWire(`/api/campaigns/${campaignId}/encounter-settings`, {}, fightSettingsWire, (status, message) => new ServerMessageError(message ?? '', status), { requireSuccess: true });
  return { hiddenRolls, reactionSeconds, pursuitRules };
}
