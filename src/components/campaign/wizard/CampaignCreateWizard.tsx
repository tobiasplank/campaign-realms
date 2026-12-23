/**
 * Campaign creation behind the IdentityGate (plan section 10.1): the
 * campaign and DM keys are created in the browser together with the
 * campaign, so the owner's keys must be unlocked first.
 */
import IdentityGate from '../../identity/IdentityGate';
import CampaignWizard from './CampaignWizard';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/identity';

interface CampaignCreateWizardProps {
  lang: Locale;
  userId: string;
  cancelHref: string;
}

export default function CampaignCreateWizard({ lang, userId, cancelHref }: CampaignCreateWizardProps) {
  const dictionary = getTranslations(lang);
  return (
    <IdentityGate userId={userId} labels={dictionary.identity}>
      {(identity) => <CampaignWizard mode="create" lang={lang} cancelHref={cancelHref} identity={identity} draftKey={`realm-campaign-draft:${userId}`} />}
    </IdentityGate>
  );
}
