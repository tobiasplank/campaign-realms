/**
 * The form of a campaign (creating it and its settings; redesign, stage 10 of
 * plan documentation/20261230_plan_redesign_foundation.md): its defaults, the
 * draft a new campaign keeps in the browser and what is sent when saving.
 */
import { ALL_SUPPLIES, parseSupplyRules } from '../../../lib/campaign/supplyRules';
import { BANNER_PRESETS, type BannerPreset } from '../../../lib/art';
import { parseCampaignCrops } from '../../../lib/images/campaignCrops';
import { DEFAULT_CAMPAIGN_MODULES, parseModulesInput } from '../../../lib/campaign/modules';
import type { CampaignPayload } from '../../../lib/campaign/wizard';
import { DEFAULT_LOG_RETENTION, DEFAULT_MESSAGE_RETENTION, parseMessageRetention } from '../../../lib/campaign/messages';
import { DEFAULT_CHARACTER_RULES, parseCharacterRulesInput } from '../../../lib/campaign/rules';
import { DEFAULT_APPROVAL_MODE, parseApprovalMode } from '../../../lib/campaign/approvalMode';
import { parseUnitChoice } from '../../../lib/campaign/units';
import { DEFAULT_ENCOUNTER_OPTIONS, parseEncounterOptionsInput } from '../../../lib/encounters/settings';
import { DEFAULT_JOURNAL_AUTHOR_MODE, parseJournalSettingsInput } from '../../../lib/journal/entry';
import { isObject } from '../../../lib/validate';
import type { CampaignFormData } from './types';

export function toInitialData(lang: string, initial?: Partial<CampaignFormData>): CampaignFormData {
  return {
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    // A new campaign starts with the creator's language (feedback 2.1).
    languages: initial?.languages?.length ? initial.languages : [lang],
    thumbnail: initial?.thumbnail ?? { url: '' },
    modules: initial?.modules ?? { ...DEFAULT_CAMPAIGN_MODULES },
    retention: initial?.retention ?? { ...DEFAULT_MESSAGE_RETENTION },
    logRetention: initial?.logRetention ?? { ...DEFAULT_LOG_RETENTION },
    rules: initial?.rules ?? { ...DEFAULT_CHARACTER_RULES, abilityMethods: [...DEFAULT_CHARACTER_RULES.abilityMethods] },
    units: initial?.units ?? 'language',
    spellsAfterRest: initial?.spellsAfterRest ?? false,
    supplies: initial?.supplies ?? ALL_SUPPLIES,
    approval: initial?.approval ?? DEFAULT_APPROVAL_MODE,
    encounters: initial?.encounters ?? { ...DEFAULT_ENCOUNTER_OPTIONS },
    journal: initial?.journal ?? { authors: DEFAULT_JOURNAL_AUTHOR_MODE },
  };
}

/**
 * Reads a create draft (the text of its localStorage entry). Each part goes
 * through the same parser as the API (modules, retention, rules), so a stale
 * or edited draft falls back to the defaults part by part instead of breaking
 * the wizard.
 */
export function parseDraft(raw: string | null, defaults: CampaignFormData): CampaignFormData | null {
  if (!raw) return null;
  try {
    const draft: unknown = JSON.parse(raw);
    if (!isObject(draft)) return null;
    const { title, description, languages, thumbnail } = draft;
    const thumbnailUrl = isObject(thumbnail) && typeof thumbnail.url === 'string' ? thumbnail.url : null;
    return {
      ...defaults,
      ...(typeof title === 'string' ? { title } : {}),
      ...(typeof description === 'string' ? { description } : {}),
      ...(Array.isArray(languages) && languages.every((value): value is string => typeof value === 'string') ? { languages } : {}),
      ...(thumbnailUrl !== null && isObject(thumbnail) ? { thumbnail: { url: thumbnailUrl, crops: parseCampaignCrops(thumbnail.crops) } } : {}),
      modules: parseModulesInput(draft.modules, defaults.modules) ?? defaults.modules,
      retention: parseMessageRetention(draft.retention) ?? defaults.retention,
      logRetention: parseMessageRetention(draft.logRetention) ?? defaults.logRetention,
      rules: parseCharacterRulesInput(draft.rules) ?? defaults.rules,
      units: parseUnitChoice(draft.units) ?? defaults.units,
      spellsAfterRest: typeof draft.spellsAfterRest === 'boolean' ? draft.spellsAfterRest : defaults.spellsAfterRest,
      supplies: parseSupplyRules(draft.supplies) ?? defaults.supplies,
      approval: parseApprovalMode(draft.approval) ?? defaults.approval,
      encounters: parseEncounterOptionsInput(draft.encounters) ?? defaults.encounters,
      journal: parseJournalSettingsInput(draft.journal) ?? defaults.journal,
    };
  } catch {
    return null;
  }
}

/** The banner a create draft would get without a picture of its own; a new one where none is kept */
export function draftBanner(raw: string | null, random: () => number = Math.random): BannerPreset {
  let kept: unknown = null;
  try {
    kept = JSON.parse(raw ?? 'null');
  } catch {
    // A broken draft is dropped as a whole (`parseDraft`)
  }
  const given = isObject(kept) ? kept.given : null;
  return BANNER_PRESETS.find((preset) => preset === given) ?? BANNER_PRESETS[Math.floor(random() * BANNER_PRESETS.length)];
}

/** What the API takes, for a new campaign and for its settings */
export function toPayload(data: CampaignFormData): CampaignPayload {
  return {
    title: data.title.trim(),
    description: data.description.trim() || null,
    languages: data.languages,
    thumbnail_url: data.thumbnail.url || null,
    thumbnail_crops: data.thumbnail.url ? parseCampaignCrops(data.thumbnail.crops) : {},
    modules: data.modules,
    message_retention: data.retention,
    log_retention: data.logRetention,
    character_rules: data.rules,
    units: data.units,
    spells_after_rest: data.spellsAfterRest,
    supplies: data.supplies,
    approval: data.approval,
    encounters: data.encounters,
    journal: data.journal,
  };
}
