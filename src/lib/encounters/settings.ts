/**
 * Options of the encounters module (phase E6) in campaigns.module_settings:
 * the loot mode new encounters start with and the one used by encounters
 * that don't name one (quick encounters, encounters saved before).
 */
import type { Json } from '../../types/database.types';
import { DEFAULT_LOOT_MODE, LOOT_MODES, type LootMode } from './prepared';

export interface EncounterModuleSettings {
  lootMode: LootMode;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads campaigns.module_settings.encounters; unknown values fall back to the defaults */
export function parseEncounterSettings(value: Json | null | undefined): EncounterModuleSettings {
  const encounters = isObject(value) && isObject(value.encounters) ? value.encounters : {};
  const lootMode = (LOOT_MODES as readonly unknown[]).includes(encounters.lootMode) ? (encounters.lootMode as LootMode) : DEFAULT_LOOT_MODE;
  return { lootMode };
}

/** DM roles change the module options */
export async function saveEncounterSettings(campaignId: string, settings: EncounterModuleSettings): Promise<EncounterModuleSettings> {
  const response = await fetch(`/api/campaigns/${campaignId}/encounter-settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  const body = (await response.json().catch(() => null)) as { success?: boolean; settings?: EncounterModuleSettings; error?: string } | null;
  if (!response.ok || !body?.success || !body.settings) throw new Error(body?.error ?? `HTTP ${response.status}`);
  return body.settings;
}
