/** Switches of the platform in the admin area and which changes shut members out (redesign, stage 11) */
import type { SystemSettings } from '../../types/database.types';

/** In the order the page shows them */
export const SETTING_SWITCHES = ['maintenance_mode', 'registration_open', 'auth_enabled', 'password_auth_allowed', 'mfa_enforced_globally'] as const;
export type SettingSwitches = Pick<SystemSettings, (typeof SETTING_SWITCHES)[number]>;

type StoredSettings = SettingSwitches & Pick<SystemSettings, 'maintenance_message'>;
type SettingValues = Partial<Record<keyof StoredSettings, boolean | string | null>>;

/** What a write changed and what stood there before, for the log; null when nothing did. Without the settings of before every value counts as changed */
export function changedSettings(before: StoredSettings | null, after: StoredSettings): { changes: SettingValues; previous: SettingValues } | null {
  const keys = ([...SETTING_SWITCHES, 'maintenance_message'] as const).filter((key) => before?.[key] !== after[key]);
  if (keys.length === 0) return null;
  return { changes: Object.fromEntries(keys.map((key) => [key, after[key]])), previous: Object.fromEntries(keys.map((key) => [key, before?.[key] ?? null])) };
}

/** What a change takes away from members who use it now; the page asks before it */
export function closedBy(before: SettingSwitches, after: SettingSwitches): ('maintenance_mode' | 'auth_enabled' | 'password_auth_allowed')[] {
  return [
    ...(after.maintenance_mode && !before.maintenance_mode ? (['maintenance_mode'] as const) : []),
    ...(before.auth_enabled && !after.auth_enabled ? (['auth_enabled'] as const) : []),
    ...(before.password_auth_allowed && !after.password_auth_allowed ? (['password_auth_allowed'] as const) : []),
  ];
}
