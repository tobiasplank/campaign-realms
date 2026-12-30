/**
 * What a DM role needs at hand while a session runs, on the campaign's
 * overview (redesign, stage 5): the plan of the session and where everybody
 * is, with the day in the campaign's world. On other pages both stand in the
 * column "At the table"; here that column leaves them out (dashboard.css).
 */
import Icon from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/dashboards';
import type { RunningSession } from '../../../lib/campaign/sessionTimer';
import { CockpitPlan, CockpitWhereabouts } from '../cockpit/CockpitParts';
import { useRunningSession } from '../workspace/useRunningSession';
import OverviewZone from './OverviewZone';
import { PLACE } from './overviewPlaces';
import { useWorldNow } from './WorldLine';

interface Props {
  lang: Locale;
  userId: string;
  campaignId: string;
  session: RunningSession | null;
  planningHref?: string;
  /** Modules that go by place are on */
  whereabouts: boolean;
  calendarHref: string;
}

function Where({ lang, userId, campaignId, whereabouts, calendarHref }: Props) {
  const t = getTranslations(lang).campaignDashboard.today;
  const { date } = useWorldNow(lang, userId, campaignId);
  if (!whereabouts && !date) return null;
  return (
    <OverviewZone title={whereabouts ? t.where : t.when}>
      <div className="realm-surface">
        <div className="realm-list-rule">
          {whereabouts && (
            <div className="realm-list-rule">
              <CockpitWhereabouts userId={userId} campaignId={campaignId} lang={lang} page />
            </div>
          )}
          {date && (
            <div className="flex flex-wrap items-center gap-x-3 px-4 py-2">
              <Icon name="calendar" size="1.375rem" className="text-fg-secondary" />
              <span className="min-w-0 flex-1 basis-36">{date}</span>
              <a href={calendarHref} className="realm-btn realm-btn--ghost realm-btn--sm">
                {t.advance}
              </a>
            </div>
          )}
        </div>
      </div>
    </OverviewZone>
  );
}

export default function SessionToday(props: Props) {
  const { session } = useRunningSession(props.campaignId, props.session);
  if (!session) return null;
  const { lang, userId, campaignId, planningHref } = props;
  return (
    <div className={PLACE.today}>
      {planningHref && <CockpitPlan userId={userId} campaignId={campaignId} planningHref={planningHref} labels={getTranslations(lang).campaignDashboard.today.plan} page />}
      <Where {...props} />
    </div>
  );
}
