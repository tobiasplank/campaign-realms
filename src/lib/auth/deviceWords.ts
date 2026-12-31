/** A device and where it was used as the settings name them. Server only (devices.ts) */
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../ui/format';
import { ASSISTANT, type DeviceNames } from './devices';

type Words = TranslationDictionary['settings']['devices'];

export function deviceWords({ browser, system }: Pick<DeviceNames, 'browser' | 'system'>, t: Words): string {
  const name = browser === ASSISTANT ? t.assistant : browser;
  return name && system ? formatMessage(t.onSystem, { browser: name, system }) : (name ?? system ?? t.unknown);
}

export function countryWords(country: string | null, locale: string): string | null {
  if (!country) return null;
  try {
    return new Intl.DisplayNames(locale, { type: 'region' }).of(country) ?? null;
  } catch {
    return null;
  }
}
