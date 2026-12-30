/** What changed about the account: the newest beside the profile, all of it on its own page */
import '../../styles/settings.css';
import Icon, { type IconName } from '../base/Icon';
import When from './When';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/settings';
import type { AccountEventKind } from '../../lib/auth/accountEvents';
import { dayWords, momentWords } from '../../lib/ui/when';

export interface HistoryEntry {
  kind: AccountEventKind;
  at: string;
  /** Device and country */
  where: string;
}

const ICONS: Record<AccountEventKind, IconName> = {
  newDevice: 'user',
  deviceSignedOut: 'log-out',
  signedOutEverywhere: 'log-out',
  passwordChanged: 'lock',
  emailChanged: 'mail',
  appOn: 'shield-check',
  appReplaced: 'shield-check',
  appOff: 'shield-alert',
  recoveryCodeUsed: 'shield-alert',
  recoveryCodesRenewed: 'files',
  seedRenewed: 'key',
  vaultPasswordChanged: 'key',
  providerConnected: 'link',
};

interface HistoryListProps {
  lang: Locale;
  entries: readonly HistoryEntry[];
  now: string;
  /** With the time of day */
  full?: boolean;
  /** Where all of them are */
  allHref?: string;
}

export default function HistoryList({ lang, entries, now, full = false, allHref }: HistoryListProps) {
  const t = getTranslations(lang).settings.history;
  return (
    <ul className="realm-surface realm-list-rule realm-settings-rows">
      {entries.map(({ kind, at, where }, index) => (
        <li key={index}>
          <Icon name={ICONS[kind]} size="1.25rem" />
          <span className="realm-settings-rows__words">
            {t.events[kind]}
            <span className="realm-settings-rows__detail">{where}</span>
          </span>
          <span className="realm-settings-rows__end">
            <When at={at} now={now} words={(date, today, zone) => (full ? momentWords(date, lang, zone) : dayWords(date, today, lang, zone))} />
          </span>
        </li>
      ))}
      {allHref && (
        <li className="realm-settings-rows__all">
          <a href={allHref} className="realm-btn realm-btn--sm">
            {t.all}
          </a>
        </li>
      )}
    </ul>
  );
}
