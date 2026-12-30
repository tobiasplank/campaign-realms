/**
 * The campaign calendar as a page of its own (redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): the menu lists it beside
 * the world, whose address it keeps (`/world?view=calendar`).
 */
import Alert from '../base/Alert';
import IdentityGate from '../identity/IdentityGate';
import { useCampaignKeys } from '../campaign/workspace/useCampaignKeys';
import CalendarPanel from './CalendarPanel';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/identity';
import '../../i18n/parts/world';
import type { Identity } from '../../lib/crypto/identity';

interface CalendarAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  isDm: boolean;
}

export default function CalendarApp(props: CalendarAppProps) {
  return (
    <IdentityGate userId={props.userId} labels={getTranslations(props.lang).identity}>
      {(identity) => <Calendar {...props} identity={identity} />}
    </IdentityGate>
  );
}

function Calendar({ campaignId, identity, isDm, lang }: CalendarAppProps & { identity: Identity }) {
  const dictionary = getTranslations(lang);
  const { keys, failed } = useCampaignKeys(campaignId, identity);
  if (failed) return <Alert tone="danger">{dictionary.world.page.loadFailed}</Alert>;
  return keys && <CalendarPanel campaignId={campaignId} keys={keys} identity={identity} isDm={isDm} lang={lang} labels={dictionary.calendar} />;
}
