/**
 * Says why a character of a campaign gains no level for now: its Experience
 * Points and levels were last written by a former member and no DM stands for
 * them, or they can't be read here (plan 20261225_plan_account_deletion.md).
 */
import Alert from '../base/Alert';
import { getTranslations } from '../../i18n';
import '../../i18n/parts/closing';
import { pageLocale } from '../../i18n/load';
import type { StandingWait } from '../../lib/campaign/advancementStore';

export default function StandingWaits({ why }: { why: StandingWait }) {
  return <Alert tone="warning">{getTranslations(pageLocale()).closing.former.standingWaits[why]}</Alert>;
}
