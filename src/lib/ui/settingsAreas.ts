/** The areas of the account settings (pages/settings/, SettingsLayout.astro), in the order they are listed in */
import type { IconName } from '../icons/registry.generated';

export const SETTINGS_AREAS = [
  { key: 'profile', href: '/settings/profile', icon: 'user' },
  { key: 'signIn', href: '/settings/sign-in', icon: 'shield-check' },
  { key: 'appearance', href: '/settings/appearance', icon: 'sun' },
  { key: 'vault', href: '/settings/vault', icon: 'key' },
  { key: 'storage', href: '/settings/storage', icon: 'hard-drive' },
  { key: 'assistant', href: '/settings/assistant', icon: 'assistant' },
] as const satisfies readonly { key: string; href: string; icon: IconName }[];

export type SettingsArea = (typeof SETTINGS_AREAS)[number]['key'];
/** What phones begin with: the list of the areas; wide windows show the first one instead */
export const SETTINGS_PATH = '/settings';
