/**
 * Shared state of the DM content area, handed to its tabs.
 */
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignLibrary } from '../../lib/campaignContent/library';
import type { RulesetManifest } from '../../lib/campaignContent/payload';

export interface ContentWorkspace {
  campaignId: string;
  /** Public id for links (browser URLs never show the UUID) */
  publicId: string;
  keys: CampaignKeys;
  identity: Identity;
  locale: Locale;
  dictionary: TranslationDictionary;
  library: CampaignLibrary;
  setLibrary: (change: (library: CampaignLibrary) => CampaignLibrary) => void;
  /** Applies a change to the ruleset manifest and stores it (retries on conflicts) */
  changeManifest: (change: (manifest: RulesetManifest) => RulesetManifest) => Promise<void>;
}

/** Lower case without diacritics, for searching names in every language */
export const searchable = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
