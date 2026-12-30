/**
 * One member of the group on the campaign's overview (redesign, stage 5):
 * the picture with the name over what the reader may know: class and level,
 * or the hit points while a session runs, and for DM roles who plays it,
 * whether that person is there and what is still missing before the session.
 * The whole tile opens the sheet; what stands above that link opens its own.
 */
import type { CSSProperties, ReactNode } from 'react';
import { formatMessage } from '../../../lib/ui/format';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/dashboards';
import '../../../styles/dashboard.css';
import type { Vital } from './vital';

interface HitPointsProps {
  hp: NonNullable<Vital['hp']>;
  dictionary: TranslationDictionary;
}

/** The thin stroke and its numbers */
export function HitPoints({ hp, dictionary }: HitPointsProps) {
  return (
    <>
      <span className="realm-group__hp" style={{ '--hp': `${hp.max > 0 ? Math.round((hp.current / hp.max) * 100) : 0}%` } as CSSProperties} aria-hidden="true" />
      <span className="realm-group__line realm-group__points">{formatMessage(dictionary.campaignDashboard.group.hitPoints, hp)}</span>
    </>
  );
}

interface Props {
  picture: ReactNode;
  name: string;
  /** Without it the tile opens nothing (a player without a character) */
  href?: string;
  hrefLabel?: string;
  /** Class and level, what kind of place this is */
  line?: string;
  vital?: Vital;
  /** Who plays it; with `online` for DM roles, who know whether they are there */
  owner?: string;
  /** When they were last there, for DM roles */
  seen?: string;
  online?: boolean;
  /** Opens what is missing before the session */
  onWhy?: () => void;
  whyLabel?: string;
  /** Marks and links below the lines */
  extra?: ReactNode;
  menu?: ReactNode;
  dictionary: TranslationDictionary;
}

export default function GroupMember({ picture, name, href, hrefLabel, line, vital, owner, seen, online, onWhy, whyLabel, extra, menu, dictionary }: Props) {
  return (
    <li className="realm-group__member">
      {picture}
      <div className="realm-group__text">
        <p className="realm-group__name">
          {href ? (
            <a href={href} className="realm-group__open" aria-label={hrefLabel}>
              {name}
            </a>
          ) : (
            name
          )}
        </p>
        {vital?.hp ? <HitPoints hp={vital.hp} dictionary={dictionary} /> : line && <p className="realm-group__line">{line}</p>}
        {(owner || onWhy) && (
          <div className="realm-group__there">
            {owner && (
              <p className={online === undefined ? 'realm-group__line' : 'realm-group__line realm-group__presence'} data-online={online || undefined}>
                <span>{owner}</span>
                {seen && <span className="realm-group__seen">{seen}</span>}
              </p>
            )}
            {onWhy && (
              <button type="button" className="realm-group__why" aria-label={whyLabel} aria-haspopup="dialog" onClick={onWhy}>
                {dictionary.campaignDashboard.readiness.notReady}
              </button>
            )}
          </div>
        )}
        {extra}
      </div>
      {menu && <div className="realm-group__menu">{menu}</div>}
    </li>
  );
}
