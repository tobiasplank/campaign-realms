/** The account's changes with device and country in words, for HistoryList.tsx. Server only */
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../ui/format';
import type { AccountEvent, AccountEventKind } from './accountEvents';
import { countryWords, deviceWords } from './deviceWords';

export interface HistoryEntry {
  kind: AccountEventKind;
  at: string;
  /** Device and country */
  where: string;
}

export const historyEntries = (events: readonly AccountEvent[], t: TranslationDictionary['settings']['devices'], locale: string): HistoryEntry[] =>
  events.map(({ kind, at, ...from }) => {
    const [detail, country] = [deviceWords(from, t), countryWords(from.country, locale)];
    return { kind, at, where: country ? formatMessage(t.place, { detail, country }) : detail };
  });
