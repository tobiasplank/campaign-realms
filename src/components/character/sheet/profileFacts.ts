/**
 * Profile facts of the story section (physical characteristics, lifestyle,
 * faith) as label/value pairs for the Persona tab and the sheet search.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import { PROFILE_FIELDS, type CharacterStorySection, type ProfileField } from '../../../lib/rules/srd521/parse';

export type ProfileFactKey = ProfileField | 'lifestyle';

/** Display order of the profile facts */
export const PROFILE_ORDER: readonly ProfileFactKey[] = [...PROFILE_FIELDS.filter((field) => field !== 'faith'), 'lifestyle', 'faith'];

/** Keys of the filled profile facts in display order */
export function profileFactKeys(story: CharacterStorySection | null): ProfileFactKey[] {
  const profile = story?.profile;
  if (!profile) return [];
  return PROFILE_ORDER.filter((key) => (key === 'lifestyle' ? !!profile.lifestyle : !!profile[key]?.trim()));
}

/** Label and value of one profile fact in the dictionary's language */
export function profileFact(story: CharacterStorySection | null, key: ProfileFactKey, dictionary: TranslationDictionary): [string, string] {
  const profile = story?.profile ?? {};
  const label = dictionary.characterWizard.detailsStep.profile[key];
  if (key === 'lifestyle') return [label, profile.lifestyle ? dictionary.rules.lifestyles[profile.lifestyle] : ''];
  return [label, profile[key]?.trim() ?? ''];
}

/** Filled profile facts in display order: [key, label, value] */
export function profileFacts(story: CharacterStorySection | null, dictionary: TranslationDictionary): [ProfileFactKey, string, string][] {
  return profileFactKeys(story).map((key) => [key, ...profileFact(story, key, dictionary)]);
}
