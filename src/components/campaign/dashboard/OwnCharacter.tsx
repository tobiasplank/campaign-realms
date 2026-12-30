/**
 * The reader's own character on the campaign's overview (redesign, stage 5):
 * picture, hit points, Armor Class and Initiative, and what is still missing
 * before the session.
 */
import type { ReactNode } from 'react';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/dashboards';
import type { PlayerReadiness } from '../../../lib/campaign/readiness';
import { formatMessage } from '../../../lib/ui/format';
import '../../../styles/dashboard.css';
import { HitPoints } from './GroupMember';
import OverviewZone from './OverviewZone';
import type { Vital } from './vital';

interface Props {
  picture: ReactNode;
  name: string;
  href: string;
  line: string;
  vital?: Vital;
  /** The reader's own line, once it is known */
  readiness: PlayerReadiness | null;
  extra?: ReactNode;
  menu?: ReactNode;
  lang: Locale;
  dictionary: TranslationDictionary;
}

export default function OwnCharacter({ picture, name, href, line, vital, readiness, extra, menu, lang, dictionary }: Props) {
  const t = dictionary.campaignDashboard;
  const issue = readiness?.character?.issues[0];
  return (
    <OverviewZone title={t.own.heading} note={readiness?.ready ? t.readiness.own.ready : undefined}>
      <div className="realm-own">
        {picture}
        <div className="min-w-0">
          <div className="realm-own__title">
            <p className="realm-own__name">
              <a href={href}>{name}</a>
            </p>
            {menu && <div className="realm-own__menu">{menu}</div>}
          </div>
          <p className="realm-group__line">{line}</p>
          {vital?.hp && <HitPoints hp={vital.hp} dictionary={dictionary} />}
          {issue && (
            <p className="mt-1 font-semibold text-warning">
              {formatMessage(t.readiness.own[issue], { character: name })}{' '}
              {issue !== 'approval' && (
                <a href={href} className="realm-details-link">
                  {t.readiness.open}
                </a>
              )}
            </p>
          )}
          {vital && (
            <p className="realm-own__values">
              <span>
                {t.own.armor} <strong>{vital.armor}</strong>
              </span>
              <span>
                {t.own.initiative} <strong>{new Intl.NumberFormat(lang, { signDisplay: 'always' }).format(vital.initiative)}</strong>
              </span>
            </p>
          )}
          {extra}
          <p className="-ml-2.5 flex flex-wrap">
            <a href={`${href}#inventory`} className="realm-btn realm-btn--ghost realm-btn--sm">
              {t.own.inventory}
            </a>
            {vital?.spells && (
              <a href={`${href}#spells`} className="realm-btn realm-btn--ghost realm-btn--sm">
                {t.own.spells}
              </a>
            )}
          </p>
        </div>
      </div>
    </OverviewZone>
  );
}
