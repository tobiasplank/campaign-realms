/**
 * Account preferences that follow the user to every device: appearance and
 * language, stored in the auth user's metadata (plan
 * 20261215_plan_system_preferences.md). Without a stored choice the device
 * decides: the OS color scheme and the browser languages.
 *
 * Metadata keys: `appearance` (plus the older top-level `theme`) and
 * `language` (the choice, 'system' included). `locale` is a different key:
 * the language of auth mails, set at sign-up and kept in line when the
 * choice changes.
 */
import { partialAppearance, type AppearanceSettings } from './appearance';
import { parseLocaleSetting, type LocaleSetting } from '../i18n/negotiate';
import { isObject } from './validate';

export interface UserPreferences {
  /** Only the settings the account stored */
  appearance: Partial<AppearanceSettings>;
  /** Undefined when the account never chose a language */
  language?: LocaleSetting;
}

/** The valid preferences in an auth user's metadata; everything else is ignored */
export function readUserPreferences(metadata: unknown): UserPreferences {
  if (!isObject(metadata)) return { appearance: {} };
  const appearance = partialAppearance({ theme: metadata.theme, ...(isObject(metadata.appearance) ? metadata.appearance : {}) });
  const language = parseLocaleSetting(metadata.language);
  return language ? { appearance, language } : { appearance };
}
