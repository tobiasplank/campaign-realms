/**
 * Time played and time of day on the sheet of an own character while its
 * campaign plays (plan 20261221_plan_next_stage/02_interface_polish.md): most
 * players spend the session there. The clock loads only once a session runs.
 */
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import type { RunningSession } from '../../../lib/campaign/sessionTimer';
import SessionRoom from './SessionRoom';
import { useRunningSession } from './useRunningSession';

const SessionClock = later(() => import('./SessionClock'), { placeholder: () => <SessionRoom /> });

export default function SheetClock({ lang, campaignId, initial }: { lang: Locale; campaignId: string; initial: RunningSession | null }) {
  const { session } = useRunningSession(campaignId, initial);
  return session && <SessionClock key={session.id} lang={lang} startedAt={session.startedAt} />;
}
