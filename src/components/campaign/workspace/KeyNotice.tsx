/**
 * Above every campaign page: says that content is missing because the member
 * lacks a key (src/lib/campaign/missingKeys.ts). It looks nothing up itself,
 * the views of the page do; it goes away once the key is there.
 */
import { useEffect, useSyncExternalStore } from 'react';
import Alert from '../../base/Alert';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/identity';
import { missingKeys, onMissingKeys, setPageCampaign } from '../../../lib/campaign/missingKeys';

export default function KeyNotice({ lang, campaignId }: { lang: Locale; campaignId: string }) {
  useEffect(() => setPageCampaign(campaignId), [campaignId]);
  const missing = useSyncExternalStore(onMissingKeys, missingKeys, () => null);
  if (!missing) return null;
  return (
    <div className="px-4 pt-4 sm:px-6">
      <Alert tone={missing === 'broken' ? 'warning' : 'info'}>{getTranslations(lang).campaignKeys.status[missing]}</Alert>
    </div>
  );
}
