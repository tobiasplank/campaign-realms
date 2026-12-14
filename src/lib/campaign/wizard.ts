/**
 * Campaign wizard logic without UI: validation and saving.
 */
import type { CampaignImageUse, ImageCrops } from '../images/crop';
import type { CampaignModules } from '../../types/database.types';
import type { TranslationDictionary } from '../../i18n/en';
import type { MessageRetention } from './messages';
import type { CampaignCharacterRules } from './rules';

export const CAMPAIGN_TITLE_MIN = 3;
export const CAMPAIGN_TITLE_MAX = 60;
export const CAMPAIGN_DESCRIPTION_MAX = 2000;

/** Campaign languages offered in the wizard (ISO 639-1) */
export const CAMPAIGN_LANGUAGES = ['de', 'en', 'fr', 'es', 'it'] as const;

/** Campaign languages from a request body: offered codes only, at least one, no repeats; else null */
export function parseCampaignLanguages(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > CAMPAIGN_LANGUAGES.length) return null;
  const languages: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') return null;
    const code = entry.trim().toLowerCase();
    if (!(CAMPAIGN_LANGUAGES as readonly string[]).includes(code) || languages.includes(code)) return null;
    languages.push(code);
  }
  return languages;
}

export interface CampaignBasics {
  title: string;
  languages: string[];
}

/** Returns a translated error for the basic info step, or null when valid. */
export function validateCampaignBasics(
  data: CampaignBasics,
  t: TranslationDictionary['campaignWizard']['validation']
): string | null {
  const title = data.title.trim();
  if (!title) return t.titleRequired;
  if (title.length < CAMPAIGN_TITLE_MIN) return t.titleMinLength;
  if (title.length > CAMPAIGN_TITLE_MAX) return t.titleMaxLength;
  if (data.languages.length === 0) return t.languageRequired;
  return null;
}

export interface CampaignPayload {
  title: string;
  description: string | null;
  languages: string[];
  thumbnail_url: string | null;
  /** Crops of the image per use (phase F8) */
  thumbnail_crops: ImageCrops<CampaignImageUse>;
  modules: CampaignModules;
  message_retention: MessageRetention;
  log_retention: MessageRetention;
  character_rules: CampaignCharacterRules;
}

export type SaveCampaignResult =
  | { ok: true; publicId?: string; campaignId?: string }
  | { ok: false; error: string | null };

/**
 * Creates a campaign or saves its settings through the existing API routes.
 * Returns the server's error message when there is one.
 */
export async function saveCampaign(
  mode: 'create' | 'settings',
  payload: CampaignPayload,
  campaignId?: string
): Promise<SaveCampaignResult> {
  const url = mode === 'create' ? '/api/campaigns/create' : `/api/campaigns/${campaignId}/settings`;

  try {
    const response = await fetch(url, {
      method: mode === 'create' ? 'POST' : 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await response.json().catch(() => null);

    if (!response.ok || !json?.success) {
      return { ok: false, error: typeof json?.error === 'string' ? json.error : null };
    }

    const publicId = mode === 'create' ? json.publicId : json.campaign?.public_id;
    const savedId = mode === 'create' ? json.campaignId : campaignId;
    return {
      ok: true,
      publicId: typeof publicId === 'string' ? publicId : undefined,
      campaignId: typeof savedId === 'string' ? savedId : undefined,
    };
  } catch (err) {
    console.error('Saving campaign failed:', err);
    return { ok: false, error: null };
  }
}
