/**
 * Above every campaign page: says that content is missing because the member
 * lacks a key (src/lib/campaign/missingKeys.ts). It looks nothing up itself,
 * the views of the page do; it goes away once the key is there. The words
 * load only when they are needed, which is rare.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import { missingKeys, onMissingKeys, setPageCampaign } from '../../../lib/campaign/missingKeys';

const KeyNoticeText = later(() => import('./KeyNoticeText'));

export default function KeyNotice({ lang, campaignId }: { lang: Locale; campaignId: string }) {
  useEffect(() => setPageCampaign(campaignId), [campaignId]);
  const missing = useSyncExternalStore(onMissingKeys, () => missingKeys(), () => null);
  return missing && <KeyNoticeText lang={lang} missing={missing} />;
}
