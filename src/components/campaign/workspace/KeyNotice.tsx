/**
 * Above every campaign page: says that content is missing because the member
 * lacks a key (src/lib/campaign/missingKeys.ts). The views of the page find
 * that out; from then on the words, which load only then, look again whenever
 * a key is handed on. Once it is there, the notice goes and every view loads
 * again in place, so nothing typed is lost.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import { resyncCampaign } from '../../../lib/realtime/client';
import { missingKeys, onKeysArrived, onMissingKeys, setPageCampaign } from '../../../lib/campaign/missingKeys';

const KeyNoticeText = later(() => import('./KeyNoticeText'));

export default function KeyNotice({ lang, userId, campaignId, isDm }: { lang: Locale; userId: string; campaignId: string; isDm: boolean }) {
  useEffect(() => setPageCampaign(campaignId), [campaignId]);
  useEffect(() => onKeysArrived(resyncCampaign), []);
  const missing = useSyncExternalStore(onMissingKeys, () => missingKeys(), () => null);
  return missing && <KeyNoticeText lang={lang} userId={userId} campaignId={campaignId} isDm={isDm} missing={missing} />;
}
